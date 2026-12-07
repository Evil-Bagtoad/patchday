/**
 * Deterministic prompt & canvas security gate.
 * Runs BEFORE any suggestion enters the queue and BEFORE any AI-generated
 * canvas HTML is accepted for publication.
 */

export const MAX_PROMPT_LENGTH = 280;
export const MAX_HANDLE_LENGTH = 32;
export const MAX_CANVAS_BYTES = 160 * 1024; // 160 KB hard cap

const BLOCKED_PROMPT_PATTERNS = [
  {
    code: "shell_escape",
    reason: "Suggestions can only change the inner canvas, not the payment panel or host shell.",
    re: /\b(delete|remove|disable|hide|bypass)\s+(the\s+)?(paywall|panel|drawer|stripe|checkout|sandbox|shell|iframe)\b/i,
  },
  {
    code: "external_redirect",
    reason: "Redirects, popups, and external tracking links are not allowed on the canvas.",
    re: /\b(redirect\s+to|window\.top|top\.location|steal\s+cookies?|phishing|wallet\s+drainer|crypto\s+drainer|keylogger)\b/i,
  },
  {
    code: "url_exfil",
    reason: "External URLs and network calls are blocked by the canvas sandbox.",
    re: /https?:\/\/|wss?:\/\//i,
  },
  {
    code: "abusive_content",
    reason: "Explicit, hateful, or illegal content is blocked.",
    re: /\b(porn|nsfw|gore|csam|kill\s+yourself|n[i1]gg[e3]r|f[a4]gg[o0]t|ch[i1]ld\s*porn)\b/i,
  },
];

const BLOCKED_CANVAS_PATTERNS = [
  {
    code: "external_script",
    reason: "External <script src> tags are forbidden.",
    re: /<script\b[^>]*\bsrc\s*=/i,
  },
  {
    code: "external_resource",
    reason: "External HTTP/HTTPS/protocol-relative URLs are forbidden inside the canvas.",
    re: /\b(?:src|href|action|poster)\s*=\s*["']\s*(?:https?:|\/\/)/i,
  },
  {
    code: "network_api",
    reason: "Network APIs (fetch, XHR, WebSocket, EventSource, sendBeacon) are forbidden.",
    re: /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/,
  },
  {
    code: "frame_escape",
    reason: "Parent/top window access is forbidden.",
    re: /\b(window\.top|window\.parent|top\.location|parent\.location|frameElement)\b/,
  },
  {
    code: "storage_or_cookie",
    reason: "Cookie and storage access is forbidden inside the sandbox.",
    re: /\b(document\.cookie|localStorage|sessionStorage|indexedDB)\b/,
  },
  {
    code: "meta_refresh",
    reason: "Meta refresh redirects are forbidden.",
    re: /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i,
  },
  {
    code: "nested_frame",
    reason: "Nested iframes, objects, and embeds are forbidden.",
    re: /<(iframe|object|embed|base)\b/i,
  },
];

/**
 * Validates and normalizes a user-submitted suggestion prompt.
 */
export function validateSuggestionInput({ prompt, handle }) {
  const cleanPrompt = String(prompt ?? "").replace(/\s+/g, " ").trim();
  if (cleanPrompt.length < 6) {
    return { ok: false, code: "too_short", error: "Describe your change in at least 6 characters." };
  }
  if (cleanPrompt.length > MAX_PROMPT_LENGTH) {
    return {
      ok: false,
      code: "too_long",
      error: `Keep suggestions under ${MAX_PROMPT_LENGTH} characters (currently ${cleanPrompt.length}).`,
    };
  }

  for (const rule of BLOCKED_PROMPT_PATTERNS) {
    if (rule.re.test(cleanPrompt)) {
      return { ok: false, code: rule.code, error: rule.reason };
    }
  }

  const rawHandle = String(handle ?? "").replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, MAX_HANDLE_LENGTH);
  const cleanHandle = rawHandle || "anonymous";

  return { ok: true, prompt: cleanPrompt, handle: cleanHandle };
}

/**
 * Scans candidate canvas HTML before publishing.
 * Returns { ok: true } or { ok: false, violations: [...] }.
 */
export function validateCanvasHtml(html) {
  if (typeof html !== "string" || html.trim().length < 40) {
    return { ok: false, violations: [{ code: "empty_html", reason: "Canvas HTML is empty or too short." }] };
  }
  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes > MAX_CANVAS_BYTES) {
    return {
      ok: false,
      violations: [{ code: "size_limit", reason: `Canvas exceeds ${MAX_CANVAS_BYTES} bytes (${bytes} bytes).` }],
    };
  }
  if (!/<!doctype\s+html>/i.test(html) || !/<html[\s>]/i.test(html) || !/<\/html>/i.test(html)) {
    return {
      ok: false,
      violations: [{ code: "invalid_document", reason: "Canvas must be a complete HTML5 document." }],
    };
  }

  const violations = [];
  for (const rule of BLOCKED_CANVAS_PATTERNS) {
    if (rule.re.test(html)) {
      violations.push({ code: rule.code, reason: rule.reason });
    }
  }
  if (violations.length > 0) {
    return { ok: false, violations };
  }
  return { ok: true, violations: [] };
}
