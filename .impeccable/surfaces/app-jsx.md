---
version: 1
slug: "app-jsx"
primary_target: "app.jsx"
related_targets: ["index.html"]
---

# triptik — thread navigator + library

Scope: the whole app (library list + three-panel thread navigator). Mode: operate. Phone-first (owner reads HN on a phone in spare moments); desktop keyboard secondary. Side-by-side replies stay on phones (owner's call).

## Direction contract

THESIS: The thread is drawn as a pedigree chart. The parent sits above, and a ruled fork line visibly descends and splits into its two replies, so the tree is drawn rather than implied by indentation. It refuses the category defaults: the indented comment scroll and the stack of floating cards.

OWN-WORLD: Ink on chart paper. Near-white cool ground and near-black ink, with hairline rules doing the structural work: no boxes, no shadows, no radius beyond 2px. One HN orange marks the live branch (the fork stroke, the focused reply's rule, progress). Schibsted Grotesk throughout with tabular figures. In dark mode the ink inverts on warm black.

STORY: The reader sees the parent, sees two replies hanging from it, taps one to descend, swipes sideways for the next pair, and taps Up to climb. They always know their depth (lineage bar) and how far they've read (progress).

FIRST VIEWPORT: Phone 390×844. Top lineage bar (44px): ‹ library, then the path as dotted lineage. Parent panel full width (~40%). A 22px fork band. Two reply panels side by side (~45%). A bottom control strip (56px + safe area) with Up on the left, ◀ n/N ▶ in the centre, and % read on the right. The primary action (descend) is a tap on a reply panel.

FORM: Pedigree / genealogy chart, IMPECCABLE'S PICK (position 1 on my grounded list), seed:18fb4df7decd8e54.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
