# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

The owner, reading Hacker News comment threads, mostly on a phone in spare moments. Keyboard use on a desktop is secondary.

## Product Purpose

triptik is a way to read a Hacker News discussion one branch at a time instead of as one long indented scroll. It shows a node (the story or a comment) and two of its direct replies. You descend into a reply, climb back to the parent, or page sideways through siblings. Success means getting through a big thread without losing your place and without the thread turning into a wall of text.

## Positioning

The three-panel "triptych": one parent above two sibling replies, so every screen is a parent with its replies, never the whole tree. This layout stays on phones too: the two replies sit side by side (confirmed by the owner).

## Operating Context

- Phone first: touch, one hand, short sessions. Swipe sideways to change sibling pairs, tap a reply to dive in, swipe down on the parent to climb, long-press a reply to preview it.
- Desktop: arrows / WASD / HJKL move around, Esc twice to go back to the library.
- A library screen lists the current top 24 HN stories.

## Capabilities and Constraints

- Data comes from the public HN Firebase API, and items are cached in memory and in localStorage with TTLs. Items are fetched lazily and a few at a time.
- Seen comments are remembered so the app can show reading progress, and each story's current position in the thread is saved.
- Single-file React 18 (UMD) app built with esbuild and deployed to GitHub Pages as static files.
- Read only: no login, voting, or replying.

## Product Principles

- The parent plus two replies is the unit; everything else is supporting chrome and should stay out of the way.
- On a phone, controls are sized for touch. Don't show keyboard hints there.
- Never lose your place: the breadcrumb, progress, and saved position must stay obvious.
