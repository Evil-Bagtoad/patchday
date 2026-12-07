import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { createApp } from "../src/server.mjs";

// Prevent ambient HTTP_PROXY from intercepting 127.0.0.1 loopback in local capture.
process.env.NO_PROXY = [process.env.NO_PROXY, "127.0.0.1", "localhost"].filter(Boolean).join(",");
process.env.no_proxy = process.env.NO_PROXY;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT_DIR, "docs", "screenshots");

function findChromium() {
  for (const bin of [process.env.CHROMIUM_BIN, "/snap/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) {
    if (bin && fs.existsSync(bin)) return bin;
  }
  throw new Error("Chromium binary not found");
}

function waitForCdp(port, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    async function poll() {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`);
        if (res.ok) {
          const pages = await res.json();
          const page = pages.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
          if (page) return resolve(page.webSocketDebuggerUrl);
        }
      } catch {
        // not ready yet
      }
      if (Date.now() > deadline) return reject(new Error("Timed out waiting for Chromium CDP"));
      setTimeout(poll, 150);
    }
    poll();
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", reject);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || "Eval error");
    }
    return res.result?.value;
  }

  async screenshot(outPath, { width, height, mobile = false }) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile,
    });
    await new Promise((r) => setTimeout(r, 450));
    const { data } = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(outPath, Buffer.from(data, "base64"));
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "patchday-shot-"));
  const tmpDb = path.join(tmpDir, "shot.db");
  const tmpCanvas = path.join(tmpDir, "generations");
  fs.mkdirSync(tmpCanvas, { recursive: true });
  fs.copyFileSync(
    path.join(ROOT_DIR, "canvas", "generations", "gen-001.html"),
    path.join(tmpCanvas, "gen-001.html")
  );

  const { server } = createApp({ dbPath: tmpDb, canvasDir: tmpCanvas, allowDemoMutate: true });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const snapCommon = path.join(os.homedir(), "snap", "chromium", "common");
  const profileBase = fs.existsSync(snapCommon) ? snapCommon : os.tmpdir();
  const profileDir = fs.mkdtempSync(path.join(profileBase, "patchday-chrome-"));
  const cdpPort = 9222 + Math.floor(Math.random() * 500);
  const chrome = spawn(
    findChromium(),
    [
      "--headless",
      "--disable-gpu",
      "--no-sandbox",
      "--no-proxy-server",
      "--remote-allow-origins=*",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${profileDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  try {
    const wsUrl = await waitForCdp(cdpPort);
    const cdp = new CdpClient(wsUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await cdp.send("Page.navigate", { url: baseUrl });
    await new Promise((r) => setTimeout(r, 1200));

    // Shot 1: Day 1 Live Canvas + Floating Dock
    await cdp.screenshot(path.join(OUT_DIR, "01-live-canvas-dock.png"), { width: 1440, height: 900 });

    // Shot 2: Open Slide-Over Queue Drawer
    await cdp.eval(`document.getElementById("open-drawer-btn").click()`);
    await new Promise((r) => setTimeout(r, 500));
    await cdp.screenshot(path.join(OUT_DIR, "02-drawer-queue.png"), { width: 1440, height: 900 });

    // Shot 3: Trigger daily AI mutation -> Gen 02 (Midnight Observatory) + History tab
    await cdp.eval(`document.getElementById("demo-mutate-btn").click()`);
    await new Promise((r) => setTimeout(r, 1200));
    await cdp.eval(`document.getElementById("tab-history").click()`);
    await new Promise((r) => setTimeout(r, 400));
    await cdp.screenshot(path.join(OUT_DIR, "03-mutated-gen2-history.png"), { width: 1440, height: 900 });

    // Shot 4: Mobile viewport (Gen 02 live canvas + floating dock)
    await cdp.eval(`document.getElementById("close-drawer-btn").click()`);
    await new Promise((r) => setTimeout(r, 400));
    await cdp.screenshot(path.join(OUT_DIR, "04-mobile-live.png"), { width: 390, height: 844, mobile: true });

    cdp.close();
    console.log("Captured 4 screenshots to", OUT_DIR);
  } finally {
    chrome.kill("SIGKILL");
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(profileDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
