# triptik

**Read Hacker News comments one branch at a time.**

[triptik.xyz](https://triptik.xyz)

<p align="center">
  <img src="docs/screenshots/phone-library-light.png" width="260" alt="The library: today's top Hacker News stories with comment counts">
  &nbsp;
  <img src="docs/screenshots/phone-story-light.png" width="260" alt="A story with its first two top-level comments side by side underneath">
  &nbsp;
  <img src="docs/screenshots/phone-thread-light.png" width="260" alt="One level down: a comment with its two replies, and a breadcrumb showing the path">
</p>

A big HN thread is one long indented scroll. On a phone the indentation runs off the side of the screen, and you can't tell whose reply you're reading.

triptik shows one comment at a time with two of its replies underneath, joined by a line like a family tree. Tap a reply to go into it. Swipe sideways for the next two replies, and tap **Up** to go back.

## What you get

- **You can see where you are.** The bar at the top shows the path from the story to the comment you're on. Tap any step to jump back to it.
- **It remembers your place.** Leave a thread and come back later, and you'll be where you stopped. A meter shows how much of the thread you've read.
- **It's made for phones.** Tap, swipe, and long-press a reply to read all of it without leaving the comment you're on.
- **It works with a keyboard too.** Use the arrow keys, WASD, or HJKL to move around. Press Esc twice to go back to the story list.
- **It's plain.** No account, ads, or tracking. Light and dark mode follow your system setting.

<p align="center">
  <img src="docs/screenshots/desktop-story-light.png" width="820" alt="Desktop layout: the story on top, two replies below, keyboard hints in the footer">
</p>

<p align="center">
  <img src="docs/screenshots/phone-story-dark.png" width="260" alt="Dark mode on a phone">
</p>

## How it works

triptik reads stories and comments from the public [Hacker News API](https://github.com/HackerNews/API). Comments load as you reach them, so even very big threads open quickly. Your reading position and the comments you've seen stay in your browser's local storage and are never sent anywhere.

It only reads. You can't log in, vote, or reply. For that, open the thread on news.ycombinator.com.

## Running it locally

```sh
npm install
npm run dev     # http://127.0.0.1:5173
npm run build   # static site in dist/
```

The whole app is one React file (`app.jsx`) built with esbuild. It deploys to GitHub Pages when changes are pushed to `main`. [DESIGN.md](DESIGN.md) covers the visual design.
