# PRODUCT.md — Patchday

## One-Sentence Mechanism
Patchday is a single live website that the internet collectively mutates once every 24 hours: visitors pay $1 to pitch a change (or boost an existing pitch) in a protected side panel, and an isolated daily AI runner applies the winning suggestion to a sandboxed full-viewport canvas while keeping a replayable archive of every generation.

## Audience & Scene
- **Who:** Curious internet wanderers, developers, designers, and community members arriving from Reddit, Hacker News, Discord, or social clips showing "Day 1 vs Day 14."
- **Scene:** Casual desktop or mobile browsing; visitors arrive expecting to immediately *see* the current state of the experiment, notice the tiny dock in the corner, open the drawer to read the wildest pitches, vote or drop $1 on their own idea, and scrub through past generations.

## Core Surfaces & Modes
1. **The Living Canvas (Experience mode):** Full-viewport sandboxed `<iframe>` displaying the current generation. The artwork/chaos leads; chrome stays out of the way.
2. **The Protected Shell — Dock + Slide-Over Drawer (Operate mode):** Fixed dark instrument layer outside the iframe. Always legible regardless of what the canvas looks like. Houses the countdown, suggestion queue, $1 pitch composer, generation history time-travel, and sandbox rules.

## Hard Constraints
- **Shell immunity:** The AI mutation runner can *only* modify files inside `canvas/`. It can never touch the shell, queue, payment flow, or security headers.
- **Strict browser isolation:** The canvas renders inside `sandbox="allow-scripts"` (no `allow-same-origin`, no `allow-top-navigation`) with `connect-src 'none'`, blocking network exfiltration, external scripts, and parent-frame navigation.
- **Zero-secret runner & smoke testing:** Daily mutations run in a throwaway job with no production secrets, pass deterministic security/moderation checks, and must render cleanly in headless Chromium before publishing.
- **Zero-cost cloud target:** Runs locally with zero npm dependencies on Node 24+ (`node:sqlite`, `node:http`) and ships with a Cloudflare Pages + Workers + D1 + GitHub Actions deployment blueprint.
