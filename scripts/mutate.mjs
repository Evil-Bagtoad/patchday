import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  openDatabase,
  getLatestGeneration,
  pickWinningSuggestion,
  recordAppliedGeneration,
} from "../src/db.mjs";
import { validateCanvasHtml } from "../src/moderation.mjs";
import { smokeTestHtml } from "./smoke-test.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a rich, interactive, CSP-compliant mutated canvas HTML document.
 * When OPENAI_API_KEY is set and useApi is true, calls the LLM API; otherwise
 * uses a deterministic theme/interaction mutator so local prototypes and CI
 * tests can exercise the full daily mutation loop offline.
 */
async function generateMutatedCanvas({ previousHtml, genNumber, prompt, authorHandle, useApi }) {
  if (useApi && process.env.OPENAI_API_KEY) {
    const model = process.env.PATCHDAY_MODEL || "gpt-4.1-mini";
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0.7,
        messages: [
          {
            role: "system",
            content:
              "You mutate a single-file HTML5 canvas page for Patchday. Output ONLY complete valid <!doctype html> HTML. " +
              "Rules: NO external URLs, NO fetch/XHR/WebSocket, NO window.top/parent access, NO cookies/localStorage, NO iframes. " +
              "Only inline <style>, inline <script>, and self-hosted /fonts/{Fraunces,Fraunces-Italic,DMSans,JetBrainsMono}.ttf. " +
              "Keep bottom-right 280x70px visually clear for the host shell dock.",
          },
          {
            role: "user",
            content: `Generation ${genNumber}. Winning prompt by @${authorHandle}: "${prompt}"\n\nPrevious HTML:\n${previousHtml}`,
          },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`LLM API returned HTTP ${res.status}`);
    }
    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content || "";
    const cleaned = raw.replace(/^```html\s*/i, "").replace(/```\s*$/, "").trim();
    return {
      html: cleaned,
      summary: `AI-mutated (${model}) from @${authorHandle}'s winning prompt.`,
    };
  }

  return buildDeterministicMutation({ genNumber, prompt, authorHandle });
}

function buildDeterministicMutation({ genNumber, prompt, authorHandle }) {
  const genPad = String(genNumber).padStart(3, "0");
  const lower = prompt.toLowerCase();

  // Pick a tailored interactive theme based on prompt keywords
  let theme = {
    name: "Midnight Observatory",
    bg: "#0B101D",
    fg: "#EDE9DF",
    muted: "#9BA7C0",
    accent: "#F59E0B",
    rule: "rgba(237, 233, 223, 0.14)",
    mode: "constellations",
    headline: "Midnight <em>Observatory</em>",
  };

  if (lower.includes("crt") || lower.includes("breakout") || lower.includes("retro") || lower.includes("game")) {
    theme = {
      name: "Phosphor Arcade",
      bg: "#0B120E",
      fg: "#D9F7E4",
      muted: "#7CA98E",
      accent: "#38D989",
      rule: "rgba(217, 247, 228, 0.16)",
      mode: "constellations",
      headline: "Phosphor <em>Arcade</em>",
    };
  } else if (lower.includes("tokyo") || lower.includes("subway") || lower.includes("brutalist")) {
    theme = {
      name: "Shibuya Timetable",
      bg: "#171614",
      fg: "#F5F2EB",
      muted: "#A6A096",
      accent: "#E64A19",
      rule: "rgba(245, 242, 235, 0.16)",
      mode: "constellations",
      headline: "Shibuya <em>Dispatch</em>",
    };
  } else if (!lower.includes("observatory") && !lower.includes("constellation") && !lower.includes("star") && !lower.includes("midnight")) {
    theme = {
      name: "Crowd Mutation",
      bg: "#121722",
      fg: "#F2EDE4",
      muted: "#9AA5B8",
      accent: "#E64A19",
      rule: "rgba(242, 237, 228, 0.14)",
      mode: "constellations",
      headline: `Mutation <em>#${genPad}</em>`,
    };
  }

  const safePrompt = escapeHtml(prompt);
  const safeAuthor = escapeHtml(authorHandle);

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Patchday — Generation ${genPad}</title>
  <style>
    @font-face { font-family: "Fraunces"; src: url("/fonts/Fraunces.ttf") format("truetype"); font-weight: 100 900; font-display: swap; }
    @font-face { font-family: "Fraunces"; src: url("/fonts/Fraunces-Italic.ttf") format("truetype"); font-weight: 100 900; font-style: italic; font-display: swap; }
    @font-face { font-family: "DM Sans"; src: url("/fonts/DMSans.ttf") format("truetype"); font-weight: 100 900; font-display: swap; }
    @font-face { font-family: "JetBrains Mono"; src: url("/fonts/JetBrainsMono.ttf") format("truetype"); font-weight: 100 800; font-display: swap; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; width: 100%; height: 100%;
      background: ${theme.bg}; color: ${theme.fg};
      font-family: "DM Sans", sans-serif; overflow-x: hidden;
      -webkit-font-smoothing: antialiased;
    }
    #sky { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 0; cursor: crosshair; }
    .stage {
      position: relative; z-index: 1; min-height: 100vh;
      display: grid; grid-template-rows: auto 1fr auto;
      padding: clamp(24px, 4vw, 56px); pointer-events: none;
    }
    .top {
      display: flex; justify-content: space-between; align-items: baseline;
      border-bottom: 1px solid ${theme.rule}; padding-bottom: 16px; gap: 16px;
    }
    .brand { font-family: "Fraunces", Georgia, serif; font-weight: 700; font-size: 1.35rem; letter-spacing: -0.02em; }
    .meta { font-family: "JetBrains Mono", monospace; font-size: 0.78rem; color: ${theme.muted}; font-variant-numeric: tabular-nums; }
    .center { align-self: center; max-width: 760px; padding: clamp(24px, 5vh, 64px) 0; }
    h1 {
      font-family: "Fraunces", Georgia, serif; font-weight: 600;
      font-size: clamp(2.8rem, 7vw, 5.4rem); line-height: 0.98;
      letter-spacing: -0.03em; margin: 0 0 22px; text-wrap: balance;
    }
    h1 em { font-style: italic; color: ${theme.accent}; font-weight: 500; }
    .prompt-quote {
      margin: 0 0 28px; padding: 16px 20px;
      border: 1px solid ${theme.rule}; border-radius: 12px;
      background: rgba(11, 16, 29, 0.72);
      font-size: clamp(1rem, 1.6vw, 1.18rem); line-height: 1.55; color: ${theme.fg};
      max-width: 58ch;
    }
    .prompt-by {
      display: block; margin-top: 10px;
      font-family: "JetBrains Mono", monospace; font-size: 0.78rem; color: ${theme.muted};
    }
    .hint {
      display: inline-flex; align-items: center; gap: 10px;
      padding: 9px 16px; border: 1px solid ${theme.rule}; border-radius: 999px;
      background: rgba(11, 16, 29, 0.8); font-size: 0.86rem; color: ${theme.muted};
      pointer-events: auto;
    }
    .hint-dot { width: 8px; height: 8px; flex-shrink: 0; border-radius: 50%; background: ${theme.accent}; }
    .bottom {
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px;
      border-top: 1px solid ${theme.rule}; padding-top: 16px; padding-right: 396px;
      font-size: 0.82rem; color: ${theme.muted};
    }
    @media (max-width: 960px) {
      .bottom { padding-right: 0; padding-bottom: 76px; }
      .top { flex-direction: column; gap: 6px; }
    }
  </style>
</head>
<body>
  <canvas id="sky" aria-label="Interactive drifting constellation field"></canvas>
  <main class="stage">
    <header class="top">
      <div class="brand">Patchday</div>
      <div class="meta">SPECIMEN GEN-${genPad} · MUTATED BY @${safeAuthor}</div>
    </header>
    <section class="center">
      <h1>${theme.headline}</h1>
      <blockquote class="prompt-quote">
        &ldquo;${safePrompt}&rdquo;
        <span class="prompt-by">Winning prompt · Applied automatically by isolated runner</span>
      </blockquote>
      <div class="hint">
        <span class="hint-dot" aria-hidden="true"></span>
        <span>Move pointer to link nearby stars · Click to launch a new star (<span id="star-count">72</span> active)</span>
      </div>
    </section>
    <footer class="bottom">
      <span>Generation ${genPad} · ${theme.name}</span>
      <span class="meta">SANDBOXED · ZERO NETWORK · ARCHIVED</span>
    </footer>
  </main>
  <script>
    (() => {
      const c = document.getElementById("sky");
      const ctx = c.getContext("2d");
      const countEl = document.getElementById("star-count");
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
      const ptr = { x: -999, y: -999 };
      const stars = [];

      function seed() {
        stars.length = 0;
        for (let i = 0; i < 72; i++) {
          stars.push({
            x: Math.random() * w,
            y: Math.random() * h,
            vx: (Math.random() - 0.5) * 0.28,
            vy: (Math.random() - 0.5) * 0.28,
            r: 1.1 + Math.random() * 1.9,
          });
        }
        countEl.textContent = String(stars.length);
      }

      function resize() {
        w = window.innerWidth;
        h = window.innerHeight;
        c.width = Math.floor(w * dpr);
        c.height = Math.floor(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (stars.length === 0) seed();
      }

      window.addEventListener("resize", resize);
      window.addEventListener("pointermove", (e) => { ptr.x = e.clientX; ptr.y = e.clientY; });
      c.addEventListener("click", (e) => {
        stars.push({ x: e.clientX, y: e.clientY, vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.4, r: 2.3 });
        if (stars.length > 140) stars.shift();
        countEl.textContent = String(stars.length);
      });

      function frame() {
        ctx.clearRect(0, 0, w, h);
        for (let i = 0; i < stars.length; i++) {
          const a = stars[i];
          if (!reduced) {
            a.x = (a.x + a.vx + w) % w;
            a.y = (a.y + a.vy + h) % h;
          }
          for (let j = i + 1; j < stars.length; j++) {
            const b = stars[j];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (d < 130) {
              ctx.strokeStyle = "rgba(237, 233, 223, " + ((1 - d / 130) * 0.22).toFixed(3) + ")";
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
          const dp = Math.hypot(a.x - ptr.x, a.y - ptr.y);
          if (dp < 190) {
            ctx.strokeStyle = "rgba(245, 158, 11, " + ((1 - dp / 190) * 0.65).toFixed(3) + ")";
            ctx.lineWidth = 1.25;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(ptr.x, ptr.y);
            ctx.stroke();
          }
          ctx.fillStyle = dp < 190 ? "${theme.accent}" : "rgba(237, 233, 223, 0.85)";
          ctx.beginPath();
          ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
          ctx.fill();
        }
        requestAnimationFrame(frame);
      }

      resize();
      requestAnimationFrame(frame);
    })();
  </script>
</body>
</html>`;

  return {
    html,
    summary: `Applied ${theme.name} mutation from @${authorHandle}'s winning prompt.`,
  };
}

export async function runLocalMutation({
  db,
  canvasDir = path.join(ROOT_DIR, "canvas", "generations"),
  useApi = false,
  skipBrowserSmoke = false,
}) {
  const winner = pickWinningSuggestion(db);
  if (!winner) {
    return { ok: false, error: "No queued suggestions available to apply." };
  }

  const latest = getLatestGeneration(db);
  const nextGen = (latest?.gen_number || 0) + 1;
  const prevPath = path.join(canvasDir, latest.file_name);
  const previousHtml = fs.existsSync(prevPath) ? fs.readFileSync(prevPath, "utf8") : "";

  const { html, summary } = await generateMutatedCanvas({
    previousHtml,
    genNumber: nextGen,
    prompt: winner.prompt,
    authorHandle: winner.author_handle,
    useApi,
  });

  // 1. Static security & CSP gate
  const gate = validateCanvasHtml(html);
  if (!gate.ok) {
    return {
      ok: false,
      error: `Security gate rejected candidate canvas: ${gate.violations.map((v) => v.reason).join("; ")}`,
    };
  }

  // 2. Headless Chromium smoke test (unless skipped for fast in-process demo)
  if (!skipBrowserSmoke) {
    const smoke = await smokeTestHtml(html);
    if (!smoke.ok) {
      return { ok: false, error: `Browser smoke test failed: ${smoke.error}` };
    }
  }

  // 3. Persist generation snapshot & update SQLite atomically
  fs.mkdirSync(canvasDir, { recursive: true });
  const fileName = `gen-${String(nextGen).padStart(3, "0")}.html`;
  fs.writeFileSync(path.join(canvasDir, fileName), html, "utf8");

  const generation = recordAppliedGeneration(db, {
    genNumber: nextGen,
    prompt: winner.prompt,
    authorHandle: winner.author_handle,
    summary,
    fileName,
    suggestionId: winner.id,
  });

  return { ok: true, generation, winner };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dbPath = process.env.PATCHDAY_DB || path.join(ROOT_DIR, "data", "patchday.db");
  const db = openDatabase(dbPath);
  const useApi = process.argv.includes("--api");
  const skipBrowserSmoke = process.argv.includes("--skip-smoke");

  runLocalMutation({ db, useApi, skipBrowserSmoke })
    .then((res) => {
      db.close();
      if (!res.ok) {
        console.error("Mutation aborted:", res.error);
        process.exit(1);
      }
      console.log(`Published Generation ${res.generation.gen_number}: ${res.generation.file_name}`);
      console.log(`Winner: @${res.winner.author_handle} (${res.winner.votes} votes) — ${res.winner.prompt}`);
    })
    .catch((err) => {
      db.close();
      console.error("Mutation error:", err);
      process.exit(1);
    });
}
