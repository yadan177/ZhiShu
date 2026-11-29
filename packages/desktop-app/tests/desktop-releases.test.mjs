import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { compareDesktopVersions, fetchDesktopRelease, matchesUpdateInfo, selectDesktopRelease, selectDomesticDesktopRelease, DOMESTIC_UPDATE_URL } = require("../build/desktop-releases.cjs");

function domestic(version = "2.3.2") {
  return { schemaVersion: 1, version, sourceCommit: "a".repeat(40), assets: [
    { name: `ZhiShu-Desktop-${version}-macOS-arm64.dmg`, size: 1234, sha256: "b".repeat(64) },
    { name: `ZhiShu-Desktop-${version}-Windows-x64.exe`, size: 2345, sha256: "c".repeat(64) },
  ] };
}

test("国内版本查询成功时不依赖 GitHub，Mac 与 Windows 使用同版本固定地址及摘要", async () => {
  for (const [platform, arch] of [["darwin", "arm64"], ["win32", "x64"]]) {
    const calls = [];
    const result = await fetchDesktopRelease(platform, arch, async (url, init) => {
      calls.push(url);
      assert.equal(init.redirect, "error");
      return Response.json(domestic());
    });
    assert.deepEqual(calls, [DOMESTIC_UPDATE_URL]);
    assert.equal(result.version, "2.3.2");
    assert.match(result.downloadUrl, /^https:\/\/zhishu\.zhinaospace\.cn\/releases\/desktop-v2.3.2\//);
    assert.match(result.fallbackDownloadUrl, /^https:\/\/github.com\/yadan177\/ZhiShu\/releases\/download\/desktop-v2.3.2\//);
    assert.equal(result.assetDigest, `sha256:${(platform === "darwin" ? "b" : "c").repeat(64)}`);
  }
});

test("国内清单损坏、缺平台或超限时回退 GitHub，资产 URL 不能由清单任意指定", async () => {
  const invalid = [null, { ...domestic(), schemaVersion: 2 }, { ...domestic(), sourceCommit: "bad" },
    { ...domestic(), assets: [] }, { ...domestic(), assets: [{ ...domestic().assets[0], sha256: "bad" }] },
    { ...domestic(), assets: [{ ...domestic().assets[0], name: "../escape.dmg" }] },
    { ...domestic(), assets: [{ ...domestic().assets[0], size: 600 * 1024 * 1024 }] },
    { ...domestic(), assets: [domestic().assets[0], domestic().assets[0]] }];
  for (const body of invalid) {
    const calls = [];
    const selected = await fetchDesktopRelease("darwin", "arm64", async (url) => {
      calls.push(url);
      return Response.json(url === DOMESTIC_UPDATE_URL ? body : [desktop("2.3.1")]);
    });
    assert.equal(selected.version, "2.3.1");
    assert.equal(calls.length, 2);
  }
  const data = domestic();
  data.assets[0].url = "https://evil.example/payload.dmg";
  assert.ok(!selectDomesticDesktopRelease(data, "darwin", "arm64").downloadUrl.includes("evil"));
  assert.equal(await fetchDesktopRelease("darwin", "x64", async () => { throw new Error("unsupported platform must not fetch"); }), undefined);
});

test("国内版本清单正文停滞达到五秒时关闭流并回退，超大清单同样被中止", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let started, cancelled = false;
  const headers = new Promise((resolve) => { started = resolve; });
  const selected = fetchDesktopRelease("darwin", "arm64", async (url) => {
    if (url !== DOMESTIC_UPDATE_URL) return Response.json([desktop("2.3.1")]);
    started();
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  });
  await headers;
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(5001);
  assert.equal((await selected).version, "2.3.1");
  assert.equal(cancelled, true);
  cancelled = false;
  const oversized = await fetchDesktopRelease("darwin", "arm64", async (url) => url !== DOMESTIC_UPDATE_URL
    ? Response.json([desktop("2.3.1")])
    : new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(65537)); }, cancel() { cancelled = true; } })));
  assert.equal(oversized.version, "2.3.1");
  assert.equal(cancelled, true);
});

function desktop(version, { draft = false, complete = true, platform = "darwin", signedFeed = false, withSums = false, digest } = {}) {
  const dmgName = `ZhiShu-Desktop-${version}-macOS-arm64.dmg`;
  const exeName = `ZhiShu-Desktop-${version}-Windows-x64.exe`;
  return {
    tag_name: `desktop-v${version}`, draft, prerelease: false,
    assets: complete ? platform === "darwin"
      ? [
          { name: dmgName, ...(digest ? { digest } : {}), size: 150000000 },
          ...(withSums ? [{ name: "SHA256SUMS.txt", size: 128 }] : []),
        ]
      : [
          ...(signedFeed ? [{ name: "latest.yml" }] : []),
          { name: exeName, ...(digest ? { digest } : {}), size: 130000000 },
          ...(withSums ? [{ name: "SHA256SUMS.txt", size: 128 }] : []),
        ]
      : [{ name: platform === "darwin" ? `ZhiShu-Desktop-${version}-macOS-arm64.zip` : "latest.yml" }],
  };
}

test("软件版本只从完整的 desktop Release 选取，忽略规则包、草稿和不完整安装包", () => {
  const releases = [
    { tag_name: "v9.0.0", assets: [{ name: "ZhiShu-Desktop-9.0.0-macOS-arm64.dmg" }] },
    desktop("1.4.0", { draft: true }),
    desktop("1.3.0", { complete: false }),
    desktop("1.2.0"), desktop("1.10.0"),
  ];
  assert.equal(selectDesktopRelease(releases, "darwin", "arm64")?.version, "1.10.0");
  assert.equal(selectDesktopRelease(releases, "darwin", "arm64")?.downloadUrl,
    "https://github.com/yadan177/ZhiShu/releases/download/desktop-v1.10.0/ZhiShu-Desktop-1.10.0-macOS-arm64.dmg");
  assert.equal(selectDesktopRelease(releases, "win32", "x64"), undefined);
  assert.equal(selectDesktopRelease(releases, "darwin", "x64"), undefined);
  assert.equal(compareDesktopVersions("1.10.0", "1.2.0"), 1);
  assert.equal(compareDesktopVersions("1.2.0", "1.2.0"), 0);
  assert.throws(() => compareDesktopVersions("1.2", "1.2.0"));
});

test("Windows 无更新清单时手动安装，有清单时仍核验自动更新资产", () => {
  const exe = "ZhiShu-Desktop-1.2.0-Windows-x64.exe";
  assert.equal(matchesUpdateInfo({ version: "1.2.0", files: [{ url: exe }] }, "1.2.0", "win32", "x64"), true);
  assert.equal(matchesUpdateInfo({ version: "1.2.0", files: [{ url: exe }, { url: "https://example.test/other.exe" }] }, "1.2.0", "win32", "x64"), false);
  assert.equal(matchesUpdateInfo({ version: "1.2.0", files: [{ url: exe }] }, "1.2.0", "darwin", "arm64"), false);
  assert.equal(matchesUpdateInfo({ version: "1.3.0", files: [{ url: exe }] }, "1.2.0", "win32", "x64"), false);
  assert.equal(selectDesktopRelease([desktop("1.2.0", { platform: "win32", complete: false })], "win32", "x64"), undefined);
  const manual = selectDesktopRelease([desktop("1.2.0", { platform: "win32" })], "win32", "x64");
  assert.equal(manual?.feedUrl, undefined);
  assert.equal(manual?.downloadUrl, "https://github.com/yadan177/ZhiShu/releases/download/desktop-v1.2.0/ZhiShu-Desktop-1.2.0-Windows-x64.exe");
  const automatic = selectDesktopRelease([desktop("1.2.0", { platform: "win32", signedFeed: true })], "win32", "x64");
  assert.equal(automatic?.feedUrl, "https://github.com/yadan177/ZhiShu/releases/download/desktop-v1.2.0/");
});

test("国内不可用时软件版本检查访问公开 GitHub desktop Release 列表", async () => {
  let requested = "";
  const release = desktop("1.2.0", { platform: "win32" });
  const selected = await fetchDesktopRelease("win32", "x64", async (url) => {
    requested = url;
    return new Response(JSON.stringify([release]), { status: 200 });
  });
  assert.match(requested, /\/releases\?per_page=100$/);
  assert.equal(selected?.feedUrl, undefined);
  assert.equal(selected?.pageUrl, "https://github.com/yadan177/ZhiShu/releases/tag/desktop-v1.2.0");
  await assert.rejects(fetchDesktopRelease("win32", "x64", async () => new Response("unavailable", { status: 503 })), /HTTP 503/);
});

test("提取 SHA256SUMS.txt 与 GitHub Release 资产 digest 供应用内安全更新校验", () => {
  const hex = "a".repeat(64);
  const rel = selectDesktopRelease(
    [desktop("2.1.2", { platform: "darwin", withSums: true, digest: `sha256:${hex.toUpperCase()}` })],
    "darwin",
    "arm64",
  );
  assert.equal(rel?.installerName, "ZhiShu-Desktop-2.1.2-macOS-arm64.dmg");
  assert.equal(rel?.checksumUrl, "https://github.com/yadan177/ZhiShu/releases/download/desktop-v2.1.2/SHA256SUMS.txt");
  assert.equal(rel?.assetDigest, `sha256:${hex}`);
  assert.equal(rel?.expectedSize, 150000000);
});
