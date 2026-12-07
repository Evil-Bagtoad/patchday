import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  openDatabase,
  getLatestGeneration,
  getGenerationByNumber,
  listGenerations,
  listQueuedSuggestions,
  createSuggestion,
  toggleVote,
  boostSuggestion,
} from "./db.mjs";
import { validateSuggestionInput } from "./moderation.mjs";
import { runLocalMutation } from "../scripts/mutate.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const CANVAS_DIR = path.join(ROOT_DIR, "canvas", "generations");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".json": "application/json; charset=utf-8",
};

export const CANVAS_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'self'; connect-src 'none'; form-action 'none'; frame-ancestors 'self'; base-uri 'none'";

export const SHELL_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

function nextMidnightUTC() {
  const now = new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  return next.toISOString();
}

function getVoterHash(req, res) {
  const cookieHeader = req.headers.cookie || "";
  const match = cookieHeader.match(/(?:^|;\s*)pd_vid=([a-f0-9]{24})/);
  let vid = match ? match[1] : null;
  if (!vid) {
    vid = crypto.randomBytes(12).toString("hex");
    res.setHeader(
      "Set-Cookie",
      `pd_vid=${vid}; Path=/api; HttpOnly; SameSite=Lax; Max-Age=31536000`
    );
  }
  return crypto.createHash("sha256").update(vid).digest("hex").slice(0, 24);
}

function readJsonBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Request body too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON payload."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  res.end(body);
}

function serveStaticFile(res, filePath, csp) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": csp,
  };
  if (ext === ".ttf" || ext === ".woff2") {
    headers["Cache-Control"] = "public, max-age=31536000, immutable";
  } else {
    headers["Cache-Control"] = "no-cache";
  }
  if (csp === SHELL_CSP) {
    headers["X-Frame-Options"] = "DENY";
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

export function createApp({ dbPath = path.join(ROOT_DIR, "data", "patchday.db"), canvasDir = CANVAS_DIR, allowDemoMutate = true } = {}) {
  const db = openDatabase(dbPath);
  const rateBuckets = new Map();

  function checkRateLimit(key, limit = 30, windowMs = 60_000) {
    const now = Date.now();
    const bucket = rateBuckets.get(key) || [];
    const recent = bucket.filter((ts) => now - ts < windowMs);
    if (recent.length >= limit) {
      rateBuckets.set(key, recent);
      return false;
    }
    recent.push(now);
    rateBuckets.set(key, recent);
    return true;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;
    const method = req.method || "GET";

    try {
      // 1. Sandboxed canvas routes
      if (method === "GET" && pathname === "/canvas/live") {
        const latest = getLatestGeneration(db);
        const target = path.join(canvasDir, path.basename(latest.file_name));
        return serveStaticFile(res, target, CANVAS_CSP);
      }

      const genMatch = method === "GET" && pathname.match(/^\/canvas\/gen\/(\d+)$/);
      if (genMatch) {
        const gen = getGenerationByNumber(db, Number(genMatch[1]));
        if (!gen) {
          res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Generation not found");
          return;
        }
        const target = path.join(canvasDir, path.basename(gen.file_name));
        return serveStaticFile(res, target, CANVAS_CSP);
      }

      // 2. Protected Shell API
      if (pathname.startsWith("/api/")) {
        const voterHash = getVoterHash(req, res);

        if (method === "GET" && pathname === "/api/state") {
          const latest = getLatestGeneration(db);
          const suggestions = listQueuedSuggestions(db, voterHash);
          const generations = listGenerations(db, 30);
          return sendJson(res, 200, {
            latestGeneration: latest,
            nextMutationAt: nextMidnightUTC(),
            queueCount: suggestions.length,
            suggestions,
            generations,
            demoMode: allowDemoMutate,
            security: {
              iframeSandbox: "allow-scripts",
              canvasCsp: CANVAS_CSP,
              maxPromptLength: 280,
              maxCanvasKb: 160,
            },
          });
        }

        if (method === "POST" && pathname === "/api/suggestions") {
          if (!checkRateLimit(`submit:${voterHash}`, 12, 60_000)) {
            return sendJson(res, 429, { error: "Slow down a bit—try pitching again in a minute." });
          }
          const body = await readJsonBody(req);
          const check = validateSuggestionInput({ prompt: body.prompt, handle: body.handle });
          if (!check.ok) {
            return sendJson(res, 400, { error: check.error, code: check.code });
          }
          const tier = body.tier === "boosted" ? "boosted" : "standard";
          const created = createSuggestion(db, {
            prompt: check.prompt,
            handle: check.handle,
            tier,
            voterHash,
          });
          return sendJson(res, 201, {
            suggestion: { ...created, voted: true },
            receipt: {
              amountCents: created.amount_cents,
              mode: "prototype_test_checkout",
            },
          });
        }

        const voteMatch = method === "POST" && pathname.match(/^\/api\/suggestions\/([a-zA-Z0-9_-]+)\/vote$/);
        if (voteMatch) {
          if (!checkRateLimit(`vote:${voterHash}`, 60, 60_000)) {
            return sendJson(res, 429, { error: "Too many votes in a short window." });
          }
          const updated = toggleVote(db, voteMatch[1], voterHash);
          if (!updated) {
            return sendJson(res, 404, { error: "Suggestion not found or already applied." });
          }
          return sendJson(res, 200, { suggestion: updated });
        }

        const boostMatch = method === "POST" && pathname.match(/^\/api\/suggestions\/([a-zA-Z0-9_-]+)\/boost$/);
        if (boostMatch) {
          if (!checkRateLimit(`boost:${voterHash}`, 20, 60_000)) {
            return sendJson(res, 429, { error: "Too many boosts in a short window." });
          }
          const updated = boostSuggestion(db, boostMatch[1]);
          if (!updated) {
            return sendJson(res, 404, { error: "Suggestion not found or already applied." });
          }
          return sendJson(res, 200, { suggestion: updated });
        }

        if (method === "POST" && pathname === "/api/demo/mutate") {
          if (!allowDemoMutate) {
            return sendJson(res, 403, { error: "Manual mutation simulation is disabled in production." });
          }
          const result = await runLocalMutation({ db, canvasDir, skipBrowserSmoke: true });
          if (!result.ok) {
            return sendJson(res, 400, { error: result.error });
          }
          return sendJson(res, 200, result);
        }

        return sendJson(res, 404, { error: "Unknown API route." });
      }

      // 3. Protected Shell static assets
      if (method === "GET") {
        const rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
        const resolved = path.resolve(PUBLIC_DIR, rel);
        if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, "index.html")) {
          res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Forbidden");
          return;
        }
        return serveStaticFile(res, resolved, SHELL_CSP);
      }

      res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Method not allowed");
    } catch (err) {
      const status = err?.status || 500;
      sendJson(res, status, { error: status === 500 ? "Internal server error." : err.message });
    }
  });

  server.on("close", () => {
    try {
      db.close();
    } catch {
      // already closed
    }
  });

  return { server, db };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3456);
  const host = process.env.HOST || "127.0.0.1";
  const allowDemoMutate = process.env.PATCHDAY_PROD !== "1";
  const { server } = createApp({ allowDemoMutate });
  server.listen(port, host, () => {
    console.log(`Patchday listening on http://${host}:${port}`);
  });
}
