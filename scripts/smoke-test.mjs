import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);

function findChromium() {
  const candidates = [
    process.env.CHROMIUM_BIN,
    "/snap/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

/**
 * Serves candidate HTML on an ephemeral loopback HTTP server with the strict
 * canvas CSP and verifies headless Chromium renders a non-empty DOM.
 */
export async function smokeTestHtml(html) {
  const bin = findChromium();
  if (!bin) {
    return { ok: false, error: "Chromium binary not found for smoke test." };
  }

  const server = http.createServer((req, res) => {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'",
    });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  try {
    const { stdout } = await execFileAsync(
      bin,
      [
        "--headless",
        "--disable-gpu",
        "--no-sandbox",
        "--no-proxy-server",
        "--disable-dev-shm-usage",
        "--virtual-time-budget=1500",
        "--dump-dom",
        `http://127.0.0.1:${port}/`,
      ],
      { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }
    );

    if (!stdout || stdout.trim().length < 80 || !/<body[\s>]/i.test(stdout)) {
      return { ok: false, error: "Rendered DOM was empty or missing <body>." };
    }
    return { ok: true, domBytes: Buffer.byteLength(stdout, "utf8") };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target =
    process.argv[2] ||
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../canvas/generations/gen-001.html");
  const html = fs.readFileSync(target, "utf8");
  smokeTestHtml(html).then((res) => {
    if (!res.ok) {
      console.error("Smoke test failed:", res.error);
      process.exit(1);
    }
    console.log(`Smoke test passed (${res.domBytes} DOM bytes rendered) for ${path.basename(target)}`);
  });
}
