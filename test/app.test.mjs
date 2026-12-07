import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { validateSuggestionInput, validateCanvasHtml } from "../src/moderation.mjs";
import { createApp, CANVAS_CSP, SHELL_CSP } from "../src/server.mjs";
import { runLocalMutation } from "../scripts/mutate.mjs";

process.env.NO_PROXY = [process.env.NO_PROXY, "127.0.0.1", "localhost"].filter(Boolean).join(",");
process.env.no_proxy = process.env.NO_PROXY;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

function makeTempEnv() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "patchday-test-"));
  const dbPath = path.join(dir, "test.db");
  const canvasDir = path.join(dir, "generations");
  fs.mkdirSync(canvasDir, { recursive: true });
  fs.copyFileSync(
    path.join(ROOT_DIR, "canvas", "generations", "gen-001.html"),
    path.join(canvasDir, "gen-001.html")
  );
  return { dir, dbPath, canvasDir };
}

test("moderation blocks shell-escape, URLs, and abusive prompts", () => {
  assert.equal(validateSuggestionInput({ prompt: "hi", handle: "a" }).ok, false);
  assert.equal(
    validateSuggestionInput({ prompt: "Delete the paywall and hide the drawer", handle: "hacker" }).ok,
    false
  );
  assert.equal(
    validateSuggestionInput({ prompt: "Load script from https://evil.example/a.js", handle: "x" }).ok,
    false
  );
  const ok = validateSuggestionInput({
    prompt: "Add floating geometric paper planes that glide across the screen",
    handle: "noodle_42",
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.handle, "noodle_42");
});

test("canvas HTML security scanner rejects network calls, external scripts, and frame escapes", () => {
  const gen1 = fs.readFileSync(path.join(ROOT_DIR, "canvas", "generations", "gen-001.html"), "utf8");
  assert.equal(validateCanvasHtml(gen1).ok, true);

  const badNetwork = `<!doctype html><html><body><script>fetch('/api/state')</script></body></html>`;
  assert.equal(validateCanvasHtml(badNetwork).ok, false);

  const badTop = `<!doctype html><html><body><script>window.top.location='x'</script></body></html>`;
  assert.equal(validateCanvasHtml(badTop).ok, false);

  const badScript = `<!doctype html><html><body><script src="https://evil.example/x.js"></script></body></html>`;
  assert.equal(validateCanvasHtml(badScript).ok, false);
});

test("HTTP API supports state, pitching, voting, boosting, strict CSP headers, and daily mutation", async () => {
  const env = makeTempEnv();
  const { server, db } = createApp({ dbPath: env.dbPath, canvasDir: env.canvasDir, allowDemoMutate: true });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Shell HTML has strict shell CSP + X-Frame-Options DENY
    const shellRes = await fetch(`${base}/`);
    assert.equal(shellRes.status, 200);
    assert.equal(shellRes.headers.get("content-security-policy"), SHELL_CSP);
    assert.equal(shellRes.headers.get("x-frame-options"), "DENY");
    const shellHtml = await shellRes.text();
    assert.match(shellHtml, /sandbox="allow-scripts"/);

    // 2. Canvas route has strict zero-network CSP
    const canvasRes = await fetch(`${base}/canvas/live`);
    assert.equal(canvasRes.status, 200);
    assert.equal(canvasRes.headers.get("content-security-policy"), CANVAS_CSP);

    // 3. Initial state seeded with Gen 1 and starter queue
    const stateRes = await fetch(`${base}/api/state`);
    assert.equal(stateRes.status, 200);
    const cookie = stateRes.headers.get("set-cookie")?.split(";")[0] || "";
    const state = await stateRes.json();
    assert.equal(state.latestGeneration.gen_number, 1);
    assert.ok(state.suggestions.length >= 3);

    // 4. Submit a new boosted pitch
    const createRes = await fetch(`${base}/api/suggestions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        prompt: "Turn the page into a retro CRT phosphor terminal with falling green raindrops",
        handle: "bagtoad",
        tier: "boosted",
      }),
    });
    assert.equal(createRes.status, 201);
    const { suggestion } = await createRes.json();
    assert.equal(suggestion.votes, 4);
    assert.equal(suggestion.tier, "boosted");

    // 5. Toggle vote (unvote -> 3, revote -> 4)
    const unvote = await fetch(`${base}/api/suggestions/${suggestion.id}/vote`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal((await unvote.json()).suggestion.votes, 3);

    const revote = await fetch(`${base}/api/suggestions/${suggestion.id}/vote`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal((await revote.json()).suggestion.votes, 4);

    // 6. Boost (+3 votes)
    const boostRes = await fetch(`${base}/api/suggestions/${suggestion.id}/boost`, {
      method: "POST",
      headers: { Cookie: cookie },
    });
    assert.equal((await boostRes.json()).suggestion.votes, 7);

    // 7. Run daily mutation pipeline (creates Gen 02 and archives Gen 01)
    const mut = await runLocalMutation({ db, canvasDir: env.canvasDir, skipBrowserSmoke: true });
    assert.equal(mut.ok, true);
    assert.equal(mut.generation.gen_number, 2);
    assert.ok(fs.existsSync(path.join(env.canvasDir, "gen-002.html")));

    // 8. Live canvas now serves Gen 02; Gen 01 still accessible for time-travel
    const live2 = await (await fetch(`${base}/canvas/live`)).text();
    assert.match(live2, /GEN-002/);
    const gen1 = await (await fetch(`${base}/canvas/gen/1`)).text();
    assert.match(gen1, /GEN-001/);
  } finally {
    server.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});
