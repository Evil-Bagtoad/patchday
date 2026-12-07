# DESIGN.md — Patchday

## Visual World
**Editorial Risograph & Archival Specimen Studio.**
- The **Day 1 Living Canvas** lives on warm archival paper (`#F5F1E8`) with deep charcoal ink (`#141311`), vermilion signal accents (`#E64A19`), and an interactive generative geometric field.
- The **Protected Outer Shell** (floating dock + slide-over drawer) lives in obsidian ink (`#111110`) with warm bone typography (`#F4EFE6`), stone secondary copy (`#9E988E`), crisp hairline rules (`#282622`), and vermilion (`#E64A19`) reserved strictly for the primary action and live pulse.
- Because the shell is high-contrast obsidian with explicit elevation, it remains unmistakably authoritative and legible even after 50 days of chaotic crowd mutations behind it.

## Typography (Self-Hosted)
- **Display:** `Fraunces` (variable optical serif, weights 400–800, italic available) — used for editorial headlines and canvas mastheads. Tracking floor `-0.03em`.
- **UI / Body:** `DM Sans` (variable grotesque, weights 400–700) — scannable queue items, controls, and drawer labels. Body measure 60–72ch.
- **Data / Stamps:** `JetBrains Mono` (variable mono, weights 400–600) — used strictly for generation IDs (`GEN 01`), countdown timers (`tabular-nums`), and technical header specs.

## Craft Rules (Impeccable Floor)
- Contrast ≥ 4.5:1 for all body and secondary copy; ≥ 3:1 for large display and UI boundaries.
- Single elevation declaration per surface (either hairline border or soft offset shadow, never both).
- No generic AI defaults: no purple gradients, no eyebrow kickers above headings, no nested cards inside cards, no gradient text, no emoji standing in for icons (all icons are custom 1.5px stroke SVGs).
- Reduced motion respected via `@media (prefers-reduced-motion: reduce)`.
- Custom themed focus rings, selection highlight, and subtle scrollbars.
