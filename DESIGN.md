# Design

triptik draws a Hacker News thread as a **pedigree chart**: ink on chart paper. A parent entry sits above its two replies, and a ruled fork line joins them. The tree is drawn, never implied by indentation. All tokens live as CSS custom properties in `index.html`.

## Color

The palette is restrained: neutrals plus one branch colour. Light and dark follow `prefers-color-scheme`.

| Token | Light | Dark | Job |
|---|---|---|---|
| `--paper` | `#fbfbf8` | `#14130f` | ground, entry fill |
| `--paper-2` | `#f1f1ec` | `#1d1c17` | pressed / hover, code blocks, skeletons |
| `--ink` | `#16150f` | `#edece5` | primary text |
| `--ink-2` | `#4f4d45` | `#b4b1a6` | secondary text, meta |
| `--ink-3` | `#6c6960` | `#8f8c82` | tertiary (timestamps, ranks, empty states) |
| `--rule` / `--rule-2` | ink at 13% / 32% | paper-ink at 12% / 30% | hairlines, disabled, dashed "no entry" |
| `--line` | `#16150f` | `#cfcdc4` | entry boxes and the fork |
| `--branch` | `#ff6600` | `#ff7a1f` | the live branch: fork stroke, focused entry, progress, lineage "here" dot |
| `--branch-ink` | `#b84000` | `#ff9147` | orange that passes contrast as text (links, focused rank) |
| `--branch-wash` | orange at 7% | orange at 9% | selected library row, pressed entry |

Orange only ever means "this branch / where you are". It is never decoration.

## Type

One family: **Schibsted Grotesk** (variable, self-hosted from `assets/fonts/`, normal and italic). UI numbers use `tabular-nums` (`.num`). Code uses the system mono stack.

| Use | Phone | ≥900px |
|---|---|---|
| Story title (parent) | 20 / 750 | 30 / 750 |
| Library row title | 17 / 600 | 18 / 600 |
| Parent body | 15.5 / 1.5 | 17 / 1.55 |
| Reply body | 14 / 1.45 | 16 / 1.55 |
| Author | 13 / 650 | 14 / 650 |
| Meta, labels | 12.5–13 | 13–14 |

Prose is capped at 72ch on desktop.

## Shape and structure

- **Entry:** a 1px `--line` box with a 2px radius, no shadow. An entry with no content is the same box, dashed in `--rule-2`.
- **Fork:** 1.5px strokes. A stem drops from the parent's centre, a crossbar runs to each reply's centre, and a drop runs into each reply. A missing reply's half is dotted. The focused (desktop) or pressed (touch) side turns `--branch`, and so does its entry's border (1px border plus 1px inset).
- **Lineage bar** (top): `‹ Library`, then the path as ringed nodes joined by short rules. The current node is a filled orange dot.
- **Control strip** (bottom, 44px targets plus the safe area): Up on the left; a pager in the centre (`‹ 1–2 of 122 ›`); `% read` with a 3px meter on the right. Keyboard hints appear only at ≥1100px with a fine pointer.
- **Preview sheet:** a bottom sheet with a 12px top radius, a grip, Close, and "Open N replies". It opens by long-pressing a reply or tapping its expand icon.
- **Icons:** authored 24px-grid SVG paths, 1.75 stroke, round caps (`ICONS` in `app.jsx`). No glyph or emoji icons.

## Layout

Stage rows are `auto · fork · 1fr`. The parent takes its content height, capped at 42dvh, and scrolls inside past that. On every width, the replies are two equal columns side by side: 10px gap on phones, 20px from 900px up. The stage maxes out at 1240px.

## Motion

Motion only shows state changes. Timings are 200–240ms on `cubic-bezier(.16,1,.3,1)`.
- Descend: the parent rises in from below, the fork draws downward (clip-path), and the replies fade in.
- Ascend: the parent drops in from above.
- Paging: the replies slide 24px in the direction of travel.
- `prefers-reduced-motion` turns all of it off.
