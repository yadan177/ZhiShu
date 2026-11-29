export type DesktopRelease = {
  version: string;
  tag: string;
  installerName: string;
  pageUrl: string;
  downloadUrl: string;
  checksumUrl?: string;
  assetDigest?: string;
  expectedSize?: number;
  feedUrl?: string;
  fallbackDownloadUrl?: string;
  fallbackChecksumUrl?: string;
};

type GithubAsset = { name?: unknown; digest?: unknown; size?: unknown };
type GithubRelease = {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
};

const repository = "yadan177/ZhiShu";
const releaseTag = /^desktop-v(\d+)\.(\d+)\.(\d+)$/;
const sha256DigestPattern = /^sha256:([a-f0-9]{64})$/i;
export const DOMESTIC_DOWNLOAD_ORIGIN = "https://zhishu.zhinaospace.cn";
export const DOMESTIC_UPDATE_URL = `${DOMESTIC_DOWNLOAD_ORIGIN}/updates/desktop.json`;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parts(version: string): number[] | undefined {
  const matched = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return matched?.slice(1).map(Number);
}

export function compareDesktopVersions(left: string, right: string): number {
  const a = parts(left);
  const b = parts(right);
  if (!a || !b || [...a, ...b].some((part) => !Number.isSafeInteger(part))) throw new Error("桌面应用版本号无效");
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

export function matchesUpdateInfo(info: { version?: unknown; files?: { url?: unknown }[] }, version: string, platform: NodeJS.Platform, arch: string): boolean {
  if (platform !== "win32" || arch !== "x64") return false;
  if (info.version !== version || !Array.isArray(info.files)) return false;
  const expected = `ZhiShu-Desktop-${version}-Windows-x64.exe`;
  const names = info.files.map((file) => file?.url);
  if (!names.includes(expected)) return false;
  return names.every((name) => name === expected);
}

function installerName(version: string, platform: NodeJS.Platform, arch: string): string | undefined {
  if (platform === "darwin" && arch === "arm64") return `ZhiShu-Desktop-${version}-macOS-arm64.dmg`;
  if (platform === "win32" && arch === "x64") return `ZhiShu-Desktop-${version}-Windows-x64.exe`;
  return undefined;
}

export function selectDesktopRelease(data: unknown, platform: NodeJS.Platform, arch: string): DesktopRelease | undefined {
  if (!Array.isArray(data)) throw new Error("软件版本服务返回的数据无效");
  let selected: DesktopRelease | undefined;
  for (const item of data as GithubRelease[]) {
    if (!item || item.draft || item.prerelease || typeof item.tag_name !== "string") continue;
    const matched = releaseTag.exec(item.tag_name);
    if (!matched) continue;
    const version = matched.slice(1).join(".");
    if (!parts(version)?.every(Number.isSafeInteger)) continue;
    const installer = installerName(version, platform, arch);
    if (!installer || !Array.isArray(item.assets)) continue;
    const assetsByName = new Map<string, GithubAsset>();
    for (const asset of item.assets as GithubAsset[]) {
      if (asset && typeof asset.name === "string") assetsByName.set(asset.name, asset);
    }
    const matchedAsset = assetsByName.get(installer);
    if (!matchedAsset) continue;
    if (selected && compareDesktopVersions(version, selected.version) <= 0) continue;
    const tag = item.tag_name;
    const rawDigest = typeof matchedAsset.digest === "string" ? sha256DigestPattern.exec(matchedAsset.digest) : null;
    const expectedSize =
      typeof matchedAsset.size === "number" && Number.isSafeInteger(matchedAsset.size) && matchedAsset.size > 0
        ? matchedAsset.size
        : undefined;
    selected = {
      version,
      tag,
      installerName: installer,
      pageUrl: `https://github.com/${repository}/releases/tag/${tag}`,
      downloadUrl: `https://github.com/${repository}/releases/download/${tag}/${installer}`,
      ...(assetsByName.has("SHA256SUMS.txt")
        ? { checksumUrl: `https://github.com/${repository}/releases/download/${tag}/SHA256SUMS.txt` }
        : {}),
      ...(rawDigest?.[1] ? { assetDigest: `sha256:${rawDigest[1].toLowerCase()}` } : {}),
      ...(expectedSize !== undefined ? { expectedSize } : {}),
      ...(platform === "win32" && assetsByName.has("latest.yml")
        ? { feedUrl: `https://github.com/${repository}/releases/download/${tag}/` }
        : {}),
    };
  }
  return selected;
}

/** 清单仅声明版本与摘要；下载地址由客户端固定生成，不接受任意 URL。 */
export function selectDomesticDesktopRelease(data: unknown, platform: NodeJS.Platform, arch: string): DesktopRelease | undefined {
  if (!isRecord(data) || data.schemaVersion !== 1 || typeof data.version !== "string" ||
      !parts(data.version)?.every(Number.isSafeInteger) || typeof data.sourceCommit !== "string" ||
      !/^[a-f0-9]{40}$/i.test(data.sourceCommit) || !Array.isArray(data.assets) || data.assets.length > 2) throw new Error("国内软件版本清单无效");
  const version = data.version;
  const tag = `desktop-v${version}`;
  const installer = installerName(version, platform, arch);
  const names = new Set([installerName(version, "darwin", "arm64"), installerName(version, "win32", "x64")]);
  const assets = new Map<string, { size: number; sha256: string }>();
  for (const asset of data.assets) {
    if (!isRecord(asset) || typeof asset.name !== "string" || !names.has(asset.name) || assets.has(asset.name) ||
        typeof asset.size !== "number" || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 512 * 1024 * 1024 ||
        typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(asset.sha256)) throw new Error("国内软件版本资产无效");
    assets.set(asset.name, { size: asset.size, sha256: asset.sha256.toLowerCase() });
  }
  const asset = installer ? assets.get(installer) : undefined;
  if (!installer || !asset) return undefined;
  return {
    version, tag, installerName: installer, pageUrl: `https://github.com/${repository}/releases/tag/${tag}`,
    downloadUrl: `${DOMESTIC_DOWNLOAD_ORIGIN}/releases/${tag}/${installer}`,
    checksumUrl: `${DOMESTIC_DOWNLOAD_ORIGIN}/releases/${tag}/SHA256SUMS.txt`,
    assetDigest: `sha256:${asset.sha256}`, expectedSize: asset.size,
    fallbackDownloadUrl: `https://github.com/${repository}/releases/download/${tag}/${installer}`,
    fallbackChecksumUrl: `https://github.com/${repository}/releases/download/${tag}/SHA256SUMS.txt`,
  };
}

async function fetchReleaseJson(url: string, timeoutMs: number, maxBytes: number, fetcher: typeof fetch): Promise<unknown> {
  const controller = new AbortController();
  let response: Response | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new DOMException("检查软件版本超时", "TimeoutError");
      controller.abort(error); reject(error);
    }, timeoutMs);
  });
  try {
    return await Promise.race([expired, (async () => {
      response = await fetcher(url, { headers: { Accept: "application/json", "User-Agent": "ZhiShu-Desktop" },
        redirect: "error", cache: "no-store", signal: controller.signal });
      if (!response.ok) {
        if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") throw new Error("GitHub API 请求频率受限，请稍后重试");
        throw new Error(`检查软件版本失败（HTTP ${response.status}）`);
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (response.body) {
        const reader = response.body.getReader();
        const cancel = () => { void reader.cancel().catch(() => {}); };
        controller.signal.addEventListener("abort", cancel, { once: true });
        try {
          for (;;) {
            controller.signal.throwIfAborted();
            const { done, value } = await reader.read();
            controller.signal.throwIfAborted();
            if (done) break;
            size += value.byteLength;
            if (size > maxBytes) throw new Error("软件版本清单体积异常");
            chunks.push(value);
          }
        } finally {
          controller.signal.removeEventListener("abort", cancel);
          await reader.cancel().catch(() => {}); reader.releaseLock();
        }
      }
      return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    })()]);
  } finally {
    clearTimeout(timer); controller.abort();
    if (response?.body && !response.body.locked) await response.body.cancel().catch(() => {});
  }
}

export async function fetchDesktopRelease(platform: NodeJS.Platform, arch: string, fetcher: typeof fetch = fetch): Promise<DesktopRelease | undefined> {
  if (!installerName("0.0.0", platform, arch)) return undefined;
  try {
    const domestic = selectDomesticDesktopRelease(await fetchReleaseJson(DOMESTIC_UPDATE_URL, 5_000, 64 * 1024, fetcher), platform, arch);
    if (domestic) return domestic;
  } catch {
    // 国内不可用或清单不完整时，转向独立的 GitHub 正式版本查询。
  }
  return selectDesktopRelease(await fetchReleaseJson(`https://api.github.com/repos/${repository}/releases?per_page=100`, 15_000, 2 * 1024 * 1024, fetcher), platform, arch);
}
