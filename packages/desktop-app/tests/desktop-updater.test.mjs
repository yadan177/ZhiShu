import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const {
  downloadVerifiedInstaller,
  isTrustedDownloadUrl,
  parseSha256Sums,
  prepareMacReplaceHelper,
  resolveMacAppTarget,
  verifyInstallerBeforeLaunch,
} = require("../build/desktop-updater.cjs");
const { fetchDesktopRelease, selectDomesticDesktopRelease } = require("../build/desktop-releases.cjs");
const { createResilientFetcher, formatGitHubNetworkError } = require("../build/resilient-fetch.cjs");

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

function makeRelease(version, installerName, payload, opts = {}) {
  const hex = opts.digestHex ?? sha256Hex(payload);
  return {
    version,
    tag: `desktop-v${version}`,
    installerName,
    pageUrl: `https://github.com/yadan177/ZhiShu/releases/tag/desktop-v${version}`,
    downloadUrl: `https://github.com/yadan177/ZhiShu/releases/download/desktop-v${version}/${installerName}`,
    ...(opts.withChecksumUrl !== false
      ? { checksumUrl: `https://github.com/yadan177/ZhiShu/releases/download/desktop-v${version}/SHA256SUMS.txt` }
      : {}),
    ...(opts.withAssetDigest !== false ? { assetDigest: `sha256:${hex}` } : {}),
    expectedSize: payload.byteLength,
  };
}

function mockDownloadClock(t) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  // 原生 AbortSignal.timeout 使用内部时钟；将它纳入同一个测试时钟，以复现旧版跨正文持续计时。
  t.mock.method(AbortSignal, "timeout", (delay) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("fixture timeout", "TimeoutError")), delay);
    return controller.signal;
  });
}

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

function domesticRelease(payload) {
  return selectDomesticDesktopRelease({ schemaVersion: 1, version: "2.3.2", sourceCommit: "a".repeat(40), assets: [
    { name: "ZhiShu-Desktop-2.3.2-macOS-arm64.dmg", size: payload.length, sha256: sha256Hex(payload) },
  ] }, "darwin", "arm64");
}

test("国内下载或校验文件返回 404/429 时切换相同版本 GitHub 并保留校验", async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-channel-fallback-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const payload = Buffer.from("official-desktop-bytes");
  const release = domesticRelease(payload);
  for (const status of [404, 429]) {
    const urls = [];
    const result = await downloadVerifiedInstaller({ release, cacheDir: path.join(root, String(status)), fetcher: async (url) => {
      urls.push(url);
      if (url.startsWith("https://zhishu.zhinaospace.cn/")) return new Response("unavailable", { status });
      if (url === release.fallbackChecksumUrl) return new Response(`${sha256Hex(payload)}  ${release.installerName}\n`);
      assert.equal(url, release.fallbackDownloadUrl);
      return new Response(payload);
    } });
    assert.deepEqual(await readFile(result.filePath), payload);
    assert.deepEqual(urls, [release.checksumUrl, release.fallbackChecksumUrl, release.fallbackDownloadUrl]);
  }
});

test("国内流中断后清理半包再回退，损坏摘要和用户取消不启动备用请求", async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-channel-stream-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const payload = Buffer.from("official-desktop-bytes");
  const release = domesticRelease(payload);
  const sums = `${sha256Hex(payload)}  ${release.installerName}\n`;
  const urls = [];
  const result = await downloadVerifiedInstaller({ release, cacheDir: path.join(root, "success"), fetcher: async (url) => {
    urls.push(url);
    if (url.endsWith("SHA256SUMS.txt")) return new Response(sums);
    if (url === release.downloadUrl) return new Response(new ReadableStream({ pull(c) { c.error(new TypeError("fetch failed")); } }));
    assert.equal(url, release.fallbackDownloadUrl);
    return new Response(payload);
  } });
  assert.equal(result.sha256, sha256Hex(payload));
  assert.deepEqual(await readdir(path.dirname(result.filePath)), [release.installerName]);
  assert.deepEqual(urls, [release.checksumUrl, release.downloadUrl, release.fallbackChecksumUrl, release.fallbackDownloadUrl]);
  for (const failure of ["hash", "cancel"]) {
    const controller = new AbortController();
    await assert.rejects(downloadVerifiedInstaller({ release, cacheDir: path.join(root, failure), signal: controller.signal, fetcher: async (url) => {
      assert.ok(!url.includes("github.com"), "安全拒绝和用户取消不能触发备用请求");
      if (failure === "cancel") controller.abort();
      return new Response(`${"f".repeat(64)}  ${release.installerName}\n`);
    } }), failure === "hash" ? /校验摘要与发布清单不一致/ : /取消|abort/i);
    assert.deepEqual(await readdir(path.join(root, failure)), []);
  }
  await assert.rejects(downloadVerifiedInstaller({ release, cacheDir: path.join(root, "bad-fallback"), fetcher: async (url) => {
    if (url === release.checksumUrl) return new Response("unavailable", { status: 503 });
    if (url === release.fallbackChecksumUrl) return new Response(`${"e".repeat(64)}  ${release.installerName}\n`);
    throw new Error("must reject conflicting fallback digest before file request");
  } }), /校验摘要与发布清单不一致/);
});

test("国内受信任地址只允许固定主机、版本目录与对应文件名", () => {
  const url = "https://zhishu.zhinaospace.cn/releases/desktop-v2.3.2/ZhiShu-Desktop-2.3.2-macOS-arm64.dmg";
  assert.equal(isTrustedDownloadUrl(url, true), true);
  for (const bad of [url.replace("https:", "http:"), url.replace(".cn/", ".cn.evil.test/"), url.replace(".cn/", ".cn:444/"),
    url.replace("https://", "https://user:password@"), url.replace("desktop-v2.3.2", "desktop-v2.3.1"), `${url}?other=1`, `${url}#other`]) {
    assert.equal(isTrustedDownloadUrl(bad, true), false, bad);
  }
});

test("连接完成后，持续接收数据的下载跨过 25 秒仍能完成", async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-updater-slow-")));
  const caller = new AbortController();
  let downloading;
  t.after(async () => { caller.abort(); await downloading?.catch(() => {}); await rm(root, { recursive: true, force: true }); });
  mockDownloadClock(t);
  const payload = Buffer.from("slow-but-progressing-download");
  const release = makeRelease("2.3.1", "ZhiShu-Desktop-2.3.1-macOS-arm64.dmg", payload, { withChecksumUrl: false });
  let body, requestSignal, receivedHeaders;
  const headers = new Promise((resolve) => { receivedHeaders = resolve; });
  downloading = downloadVerifiedInstaller({ release, cacheDir: root, signal: caller.signal, fetcher: async (_url, init) => {
    requestSignal = init.signal;
    const stream = new ReadableStream({ start(controller) {
      body = controller;
      requestSignal.addEventListener("abort", () => { try { controller.error(requestSignal.reason); } catch {} }, { once: true });
    } });
    receivedHeaders();
    return new Response(stream);
  } });
  downloading.catch(() => {});
  await headers; await nextTurn();
  t.mock.timers.tick(25_001);
  assert.equal(requestSignal.aborted, false, "响应头完成后，连接超时不能中断正文");
  body.enqueue(payload.subarray(0, 10)); await nextTurn();
  t.mock.timers.tick(25_001);
  body.enqueue(payload.subarray(10)); body.close();
  const result = await downloading;
  assert.equal(result.sha256, sha256Hex(payload));
  assert.deepEqual(await readFile(result.filePath), payload);
});

test("连接未返回响应头时仍按 25 秒期限中断", async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-updater-connect-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  mockDownloadClock(t);
  const release = makeRelease("2.3.1", "ZhiShu-Desktop-2.3.1-macOS-arm64.dmg", Buffer.from("payload"), { withChecksumUrl: false });
  let connecting;
  const started = new Promise((resolve) => { connecting = resolve; });
  const downloading = downloadVerifiedInstaller({ release, cacheDir: root, fetcher: (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }); connecting();
  }) });
  const rejected = assert.rejects(downloading, { name: "TimeoutError" });
  await started; t.mock.timers.tick(25_001); await rejected;
  assert.deepEqual(await readdir(root), []);
});

test("响应头完成后用户取消仍传递到下载请求并清理残留", async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-updater-stream-cancel-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const caller = new AbortController();
  const release = makeRelease("2.3.1", "ZhiShu-Desktop-2.3.1-macOS-arm64.dmg", Buffer.from("payload"), { withChecksumUrl: false });
  let requestSignal, receivedHeaders;
  const headers = new Promise((resolve) => { receivedHeaders = resolve; });
  const downloading = downloadVerifiedInstaller({ release, cacheDir: root, signal: caller.signal, fetcher: async (_url, init) => {
    requestSignal = init.signal;
    const stream = new ReadableStream({ start(controller) {
      requestSignal.addEventListener("abort", () => controller.error(requestSignal.reason), { once: true });
    } });
    receivedHeaders(); return new Response(stream);
  } });
  const rejected = assert.rejects(downloading, /取消|abort/i);
  await headers; await nextTurn(); caller.abort(); await rejected;
  assert.equal(requestSignal.aborted, true);
  assert.deepEqual(await readdir(root), []);
});

test("校验清单正文停滞时按空闲期限中断并关闭流", async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-updater-checksum-idle-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  mockDownloadClock(t);
  const release = makeRelease("2.3.1", "ZhiShu-Desktop-2.3.1-macOS-arm64.dmg", Buffer.from("payload"));
  let receivedHeaders, cancelled = false;
  const headers = new Promise((resolve) => { receivedHeaders = resolve; });
  const downloading = downloadVerifiedInstaller({ release, cacheDir: root, fetcher: async (url) => {
    assert.equal(url, release.checksumUrl);
    receivedHeaders(); return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  } });
  const rejected = assert.rejects(downloading, /长时间|超时/);
  await headers; await nextTurn(); t.mock.timers.tick(45_001); await rejected;
  assert.equal(cancelled, true);
  assert.deepEqual(await readdir(root), []);
});

test("校验清单超过 64 KiB 时立即停止读取", async (t) => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-updater-checksum-limit-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const release = makeRelease("2.3.1", "ZhiShu-Desktop-2.3.1-macOS-arm64.dmg", Buffer.from("payload"));
  let cancelled = false;
  await assert.rejects(downloadVerifiedInstaller({ release, cacheDir: root, fetcher: async (url) => {
    assert.equal(url, release.checksumUrl);
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(65 * 1024)); }, cancel() { cancelled = true; } }));
  } }), /校验清单体积异常/);
  assert.equal(cancelled, true);
  assert.deepEqual(await readdir(root), []);
});

test("SHA256SUMS 解析与受信任下载域名规则严格生效", () => {
  const hash = "a".repeat(64);
  const content = [
    "# comment",
    `${hash}  ZhiShu-Desktop-2.1.2-macOS-arm64.dmg`,
    `${"b".repeat(64)} *ZhiShu-Desktop-2.1.2-Windows-x64.exe`,
  ].join("\n");
  assert.equal(parseSha256Sums(content, "ZhiShu-Desktop-2.1.2-macOS-arm64.dmg"), hash);
  assert.equal(parseSha256Sums(content, "ZhiShu-Desktop-2.1.2-Windows-x64.exe"), "b".repeat(64));
  assert.equal(parseSha256Sums(content, "../escape.dmg"), undefined);

  assert.equal(
    isTrustedDownloadUrl("https://github.com/yadan177/ZhiShu/releases/download/desktop-v2.1.2/ZhiShu-Desktop-2.1.2-macOS-arm64.dmg", true),
    true,
  );
  assert.equal(
    isTrustedDownloadUrl("http://github.com/yadan177/ZhiShu/releases/download/desktop-v2.1.2/ZhiShu-Desktop-2.1.2-macOS-arm64.dmg", true),
    false,
  );
  assert.equal(
    isTrustedDownloadUrl("https://github.com/other/repo/releases/download/desktop-v2.1.2/a.dmg", true),
    false,
  );
  assert.equal(isTrustedDownloadUrl("https://objects.githubusercontent.com/github-production-release-asset/123", false), true);
  assert.equal(isTrustedDownloadUrl("https://evil.example/fake.dmg", false), false);
});

test("应用内下载支持受信任 CDN 重定向、双向 SHA-256 校验、缓存复用与旧包清理", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-updater-ok-")));
  try {
    const cacheDir = path.join(root, "software-updates");
    await mkdir(cacheDir, { recursive: true });
    // 预置旧版安装包，验证成功下载新版后自动清理
    await writeFile(path.join(cacheDir, "ZhiShu-Desktop-2.1.0-macOS-arm64.dmg"), "stale-old-dmg");

    const payload = Buffer.from("fake-dmg-binary-payload-".repeat(2048));
    const hex = sha256Hex(payload);
    const release = makeRelease("2.1.2", "ZhiShu-Desktop-2.1.2-macOS-arm64.dmg", payload);
    const sumsText = `${hex}  ${release.installerName}\n`;

    let downloadHits = 0;
    const progresses = [];
    let verifiedCalled = false;

    const fetcher = async (url) => {
      if (url === release.checksumUrl) {
        return new Response(sumsText, { status: 200 });
      }
      if (url === release.downloadUrl) {
        downloadHits++;
        return new Response(null, {
          status: 302,
          headers: { location: "https://objects.githubusercontent.com/zhishu/2.1.2.dmg" },
        });
      }
      if (url === "https://objects.githubusercontent.com/zhishu/2.1.2.dmg") {
        const half = Math.floor(payload.byteLength / 2);
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(payload.subarray(0, half));
            controller.enqueue(payload.subarray(half));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-length": String(payload.byteLength) },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const first = await downloadVerifiedInstaller({
      release,
      cacheDir,
      fetcher,
      onProgress: (p) => progresses.push(p),
      onVerifying: () => {
        verifiedCalled = true;
      },
    });
    assert.equal(first.cached, false);
    assert.equal(first.sha256, hex);
    assert.equal(first.size, payload.byteLength);
    assert.equal(verifiedCalled, true);
    assert.ok(progresses.includes(100));
    assert.deepEqual(await readdir(cacheDir), [release.installerName]);
    assert.equal(downloadHits, 1);

    // 二次调用复用已校验缓存，不再重复发起网络下载
    const second = await downloadVerifiedInstaller({ release, cacheDir, fetcher });
    assert.equal(second.cached, true);
    assert.equal(second.filePath, first.filePath);
    assert.equal(downloadHits, 1);

    // 启动前 TOCTOU 复核：完整通过，篡改后立拦截
    await verifyInstallerBeforeLaunch(first.filePath, hex);
    await writeFile(first.filePath, "tampered-after-download");
    await assert.rejects(() => verifyInstallerBeforeLaunch(first.filePath, hex), /内容发生变化/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("拦截 SHA-256 篡改、清单与 API 摘要冲突、恶意重定向、超限体积与取消下载", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-updater-fail-")));
  try {
    const cacheDir = path.join(root, "cache");
    const goodPayload = Buffer.from("expected-binary-content");
    const badPayload = Buffer.from("tampered-binary-content");

    // 1. 实际下载内容与 SHA-256 不匹配：拒绝且不残留 .part
    const release1 = makeRelease("2.1.2", "ZhiShu-Desktop-2.1.2-Windows-x64.exe", goodPayload);
    await assert.rejects(
      () =>
        downloadVerifiedInstaller({
          release: release1,
          cacheDir,
          fetcher: async (url) => {
            if (url === release1.checksumUrl) return new Response(`${sha256Hex(goodPayload)}  ${release1.installerName}\n`);
            return new Response(badPayload, { status: 200 });
          },
        }),
      /SHA-256 校验失败/,
    );
    assert.deepEqual(await readdir(cacheDir), []);

    // 2. SHA256SUMS.txt 与 GitHub API digest 冲突：拒绝下载
    await assert.rejects(
      () =>
        downloadVerifiedInstaller({
          release: release1,
          cacheDir,
          fetcher: async (url) => {
            if (url === release1.checksumUrl) return new Response(`${"f".repeat(64)}  ${release1.installerName}\n`);
            throw new Error("should not download");
          },
        }),
      /校验摘要与发布清单不一致/,
    );

    // 3. 恶意重定向到非受信任域名：立即拦截
    await assert.rejects(
      () =>
        downloadVerifiedInstaller({
          release: release1,
          cacheDir,
          fetcher: async (url) => {
            if (url === release1.checksumUrl) return new Response(`${sha256Hex(goodPayload)}  ${release1.installerName}\n`);
            return new Response(null, { status: 302, headers: { location: "https://evil.example/payload.exe" } });
          },
        }),
      /不受信任的域名/,
    );

    // 4. 超过安全体积上限：拦截并清理 .part
    await assert.rejects(
      () =>
        downloadVerifiedInstaller({
          release: release1,
          cacheDir,
          maxBytes: 8,
          fetcher: async (url) => {
            if (url === release1.checksumUrl) return new Response(`${sha256Hex(goodPayload)}  ${release1.installerName}\n`);
            return new Response(goodPayload, { status: 200 });
          },
        }),
      /超过安全上限/,
    );
    assert.deepEqual(await readdir(cacheDir), []);

    // 5. 缓存目录为符号链接（非 Windows）时拒绝写入
    if (process.platform !== "win32") {
      const outside = path.join(root, "outside");
      await mkdir(outside);
      const linkedCache = path.join(root, "linked-cache");
      await symlink(outside, linkedCache);
      await assert.rejects(
        () => downloadVerifiedInstaller({ release: release1, cacheDir: linkedCache, fetcher: async () => new Response("") }),
        /符号链接/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("macOS 目标应用目录安全判定与原子替换辅助脚本生成", { skip: process.platform === "win32" }, async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mac-target-")));
  try {
    const fakeHome = path.join(root, "home");
    const appDir = path.join(fakeHome, "Applications/智枢.app");
    await mkdir(path.join(appDir, "Contents/MacOS"), { recursive: true });
    const execPath = path.join(appDir, "Contents/MacOS/智枢");

    // 1. 用户 ~/Applications 下的真实可写 .app 支持自动替换
    const ok = await resolveMacAppTarget(execPath, fakeHome);
    assert.deepEqual(ok, { appPath: appDir, canAutoReplace: true });

    // 2. AppTranslocation 路径禁止自动替换（回退打开 DMG）
    const translocated = await resolveMacAppTarget(
      "/private/var/folders/xx/T/AppTranslocation/ABC/d/智枢.app/Contents/MacOS/智枢",
      fakeHome,
    );
    assert.equal(translocated?.canAutoReplace, false);

    // 3. Downloads 等非标准目录禁止自动替换
    const downloads = await resolveMacAppTarget(path.join(fakeHome, "Downloads/智枢.app/Contents/MacOS/智枢"), fakeHome);
    assert.equal(downloads?.canAutoReplace, false);

    // 4. 辅助替换脚本复核 DMG 摘要后以 0o700 落盘并通过位置参数传参（无命令注入）
    const cacheDir = path.join(root, "updates");
    await mkdir(cacheDir, { recursive: true });
    const dmgPath = path.join(cacheDir, "ZhiShu-Desktop-2.1.2-macOS-arm64.dmg");
    const dmgBytes = Buffer.from("verified-dmg-bytes");
    await writeFile(dmgPath, dmgBytes);
    const helper = await prepareMacReplaceHelper({
      cacheDir,
      dmgPath,
      expectedSha256: sha256Hex(dmgBytes),
      targetAppPath: appDir,
      currentPid: 99999,
    });
    assert.equal(helper.command, "/bin/sh");
    assert.equal(helper.args[1], "99999");
    assert.equal(helper.args[2], dmgPath);
    assert.equal(helper.args[3], appDir);
    assert.equal((await lstat(helper.scriptPath)).mode & 0o777, 0o700);
    const scriptText = await readFile(helper.scriptPath, "utf8");
    assert.match(scriptText, /hdiutil attach/);
    assert.match(scriptText, /ditto "\$SRC_APP" "\$STAGING"/);
    assert.match(scriptText, /mv "\$BACKUP" "\$TARGET_APP"/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("GitHub 网络请求具备瞬态单次重试、超时/限流友好提示与取消透传", async () => {
  // 1. HTTP 503 瞬态故障自动重试一次并成功
  let http503Attempts = 0;
  const retry503 = createResilientFetcher(async () => {
    http503Attempts++;
    if (http503Attempts === 1) return new Response("unavailable", { status: 503 });
    return new Response("ok", { status: 200 });
  }, 5);
  const res1 = await retry503("https://api.github.com/repos/yadan177/ZhiShu/releases");
  assert.equal(res1.status, 200);
  assert.equal(http503Attempts, 2);

  // 2. 瞬态网络波动（fetch failed）自动重试一次并成功
  let netAttempts = 0;
  const retryNet = createResilientFetcher(async () => {
    netAttempts++;
    if (netAttempts === 1) throw new TypeError("fetch failed");
    return new Response("recovered", { status: 200 });
  }, 5);
  const res2 = await retryNet("https://api.github.com/repos/yadan177/ZhiShu/releases");
  assert.equal(await res2.text(), "recovered");
  assert.equal(netAttempts, 2);

  // 3. 连续失败转换为可读中文网络提示
  let alwaysFailAttempts = 0;
  const alwaysFail = createResilientFetcher(async () => {
    alwaysFailAttempts++;
    throw new TypeError("fetch failed");
  }, 5);
  await assert.rejects(() => alwaysFail("https://api.github.com/test"), /无法连接 GitHub/);
  assert.equal(alwaysFailAttempts, 2);

  // 4. 用户主动取消不重试、直接透传中断
  const controller = new AbortController();
  controller.abort();
  let cancelAttempts = 0;
  const cancelFetcher = createResilientFetcher(async () => {
    cancelAttempts++;
    return new Response("should not run");
  }, 5);
  await assert.rejects(() => cancelFetcher("https://api.github.com/test", { signal: controller.signal }), /请求已取消/);
  assert.equal(cancelAttempts, 0);

  // 5. AbortSignal.timeout 超时不重试，输出友好中文超时提示
  let timeoutAttempts = 0;
  const timeoutFetcher = createResilientFetcher(async (_url, init) => {
    timeoutAttempts++;
    return await new Promise((_resolve, reject) => {
      // Node 22 中 AbortSignal.timeout() 内部计时器默认 unref，需挂接可清理的 ref 计时器防止测试事件循环提前退出
      const keepAlive = setTimeout(() => reject(new Error("fallback timeout")), 5000);
      init?.signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(keepAlive);
          reject(init.signal?.reason ?? new Error("TimeoutError"));
        },
        { once: true },
      );
    });
  }, 5);
  await assert.rejects(
    () => timeoutFetcher("https://api.github.com/test", { signal: AbortSignal.timeout(20) }),
    /连接 GitHub 超时/,
  );
  assert.equal(timeoutAttempts, 1);

  // 6. formatGitHubNetworkError 覆盖超时与代理错误
  assert.match(formatGitHubNetworkError(new Error("net::ERR_PROXY_CONNECTION_FAILED")).message, /无法连接 GitHub/);
  assert.match(formatGitHubNetworkError(new Error("net::ERR_TIMED_OUT")).message, /连接 GitHub 超时/);

  // 7. fetchDesktopRelease 遇到 GitHub API 403 限流返回明确中文提示
  await assert.rejects(
    () =>
      fetchDesktopRelease("darwin", "arm64", async () =>
        new Response("rate limited", {
          status: 403,
          headers: { "x-ratelimit-remaining": "0" },
        }),
      ),
    /请求频率受限/,
  );
});
