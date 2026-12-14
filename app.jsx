// app.jsx — triptik, a three-panel Hacker News comment navigator.
//
// HN API (Firebase, public, no auth, no documented rate limit):
//   topstories.json      → array of story IDs (top ~500)
//   item/<id>.json       → one item (story or comment), with `kids` (array of IDs)
//
// Caching strategy (aggressive, since deep comment trees fan out fast):
//   1. In-memory Map (per-session) of every fetched item.
//   2. localStorage backing with TTLs:
//        - top-stories list:       5 min
//        - story headers (kind=story): 30 min
//        - comments (immutable-ish): 7 days
//   3. In-flight de-dup: one Promise per id, never re-fetch in parallel.
//   4. Concurrency cap: at most CONCURRENCY parallel network requests.
//   5. Lazy fetch: only request items that are about to be shown
//      (current node, its first 4 visible kids, parent), never the whole tree.

const { useState, useEffect, useRef, useMemo, useCallback } = React;

// ─── HN cache + fetch layer ─────────────────────────────────────────────────
const HN_BASE = "https://hacker-news.firebaseio.com/v0";
const CACHE_KEY = "hn:item:";
const TOP_KEY   = "hn:topstories";
const TTL_TOP     = 5 * 60 * 1000;          // 5 min
const TTL_STORY   = 30 * 60 * 1000;         // 30 min
const TTL_COMMENT = 7 * 24 * 60 * 60 * 1000; // 7 days
const CONCURRENCY = 4;

const memCache = new Map();   // id -> item
const inflight = new Map();   // id -> Promise

let active = 0;
const queue = [];
function pump() {
  while (active < CONCURRENCY && queue.length) {
    const job = queue.shift();
    active++;
    job().finally(() => { active--; pump(); });
  }
}
function schedule(fn) {
  return new Promise((resolve, reject) => {
    queue.push(() => fn().then(resolve, reject));
    pump();
  });
}

function lsGet(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { v, t } = JSON.parse(raw);
    return { value: v, ts: t };
  } catch { return null; }
}
function lsSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify({ v: value, t: Date.now() })); } catch {}
}

function ttlFor(item) {
  if (!item) return TTL_COMMENT;
  if (item.type === "story" || item.type === "job" || item.type === "poll") return TTL_STORY;
  return TTL_COMMENT;
}

async function fetchItem(id) {
  if (id == null) return null;
  if (memCache.has(id)) return memCache.get(id);

  const cached = lsGet(CACHE_KEY + id);
  if (cached && cached.value) {
    const age = Date.now() - cached.ts;
    if (age < ttlFor(cached.value)) {
      memCache.set(id, cached.value);
      return cached.value;
    }
  }
  if (inflight.has(id)) return inflight.get(id);

  const p = schedule(async () => {
    const res = await fetch(`${HN_BASE}/item/${id}.json`);
    if (!res.ok) throw new Error(`HN ${res.status}`);
    const item = await res.json();
    if (item) {
      memCache.set(id, item);
      lsSet(CACHE_KEY + id, item);
    } else if (cached && cached.value) {
      memCache.set(id, cached.value);
      return cached.value;
    }
    return item;
  }).finally(() => inflight.delete(id));

  inflight.set(id, p);
  return p;
}

async function fetchTopStories() {
  const cached = lsGet(TOP_KEY);
  if (cached && cached.value && Date.now() - cached.ts < TTL_TOP) {
    return cached.value;
  }
  const res = await fetch(`${HN_BASE}/topstories.json`);
  if (!res.ok) {
    if (cached && cached.value) return cached.value;
    throw new Error(`HN ${res.status}`);
  }
  const ids = await res.json();
  lsSet(TOP_KEY, ids);
  return ids;
}

// Time formatter — HN gives unix seconds.
function relTime(unixSec) {
  if (!unixSec) return "";
  const sec = Math.floor(Date.now() / 1000) - unixSec;
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h`;
  if (sec < 86400 * 30) return `${Math.floor(sec / 86400)}d`;
  if (sec < 86400 * 365) return `${Math.floor(sec / 86400 / 30)}mo`;
  return `${Math.floor(sec / 86400 / 365)}y`;
}

function domainOf(url) {
  if (!url) return "";
  try { return new URL(url).hostname.replace(/^www\./, ""); }
  catch { return ""; }
}

function ago(unixSec) { const r = relTime(unixSec); return r ? `${r} ago` : ""; }
function cls(...xs) { return xs.filter(Boolean).join(" "); }
function stop(e) { e.stopPropagation(); }
function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

// ─── HN text → React ────────────────────────────────────────────────────────
// HN sends comment HTML whose first paragraph is bare and later ones open with
// an unclosed <p>, plus <i>, <a> and <pre><code>. DOMParser builds an inert
// tree; we rebuild an allowlist of it as React nodes so paragraphs survive and
// links stay tappable (http/https only).
function inlineNodes(nodes, keyBase) {
  return nodes.map((n, i) => toReact(n, `${keyBase}.${i}`));
}
function toReact(n, key) {
  if (n.nodeType === 3) return n.nodeValue;
  if (n.nodeType !== 1) return null;
  const tag = n.tagName.toLowerCase();
  const kids = inlineNodes([...n.childNodes], key);
  switch (tag) {
    case "i": case "em": return <em key={key}>{kids}</em>;
    case "b": case "strong": return <strong key={key}>{kids}</strong>;
    case "code": return <code key={key}>{kids}</code>;
    case "br": return <br key={key}/>;
    case "a": {
      const href = n.getAttribute("href") || "";
      if (!/^https?:\/\//i.test(href)) return <React.Fragment key={key}>{kids}</React.Fragment>;
      return <a key={key} href={href} target="_blank" rel="noreferrer noopener" onClick={stop}>{kids}</a>;
    }
    default: return <React.Fragment key={key}>{kids}</React.Fragment>;
  }
}
function paragraph(nodes, k) {
  const text = nodes.map(n => n.textContent).join("");
  if (!text.trim()) return null;
  return (
    <p key={k} className={/^\s*>/.test(text) ? "quote" : undefined}>
      {inlineNodes(nodes, `p${k}`)}
    </p>
  );
}
function parseHN(html) {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const out = [];
  let inline = [];
  const flush = () => { if (inline.length) { out.push(paragraph(inline, out.length)); inline = []; } };
  for (const n of doc.body.childNodes) {
    const tag = n.nodeType === 1 ? n.tagName.toLowerCase() : "";
    if (tag === "p") { flush(); out.push(paragraph([...n.childNodes], out.length)); }
    else if (tag === "pre") { flush(); out.push(<pre key={out.length}>{inlineNodes([...n.childNodes], `pre${out.length}`)}</pre>); }
    else inline.push(n);
  }
  flush();
  return out;
}
function HNText({ html }) {
  const blocks = useMemo(() => parseHN(html), [html]);
  return <div className="prose">{blocks}</div>;
}

// ─── Viewport hook ──────────────────────────────────────────────────────────
function useIsMobile() {
  const get = () => typeof window !== "undefined" &&
    (window.matchMedia("(max-width: 720px)").matches ||
     window.matchMedia("(pointer: coarse)").matches && window.innerWidth < 900);
  const [m, setM] = useState(get);
  useEffect(() => {
    const onResize = () => setM(get());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return m;
}

// ─── React hook: fetch item ─────────────────────────────────────────────────
function useItem(id) {
  const [item, setItem] = useState(() => (id != null && memCache.get(id)) || null);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (id == null) { setItem(null); return; }
    if (memCache.has(id)) { setItem(memCache.get(id)); return; }
    let alive = true;
    setItem(null);
    fetchItem(id).then(it => { if (alive) setItem(it || null); })
      .catch(e => { if (alive) setError(e); });
    return () => { alive = false; };
  }, [id]);
  return { item, error };
}

// Prefetch a list of ids without rendering — eagerly warms cache.
function prefetch(ids) {
  for (const id of (ids || [])) {
    if (id != null && !memCache.has(id) && !inflight.has(id)) {
      fetchItem(id).catch(() => {});
    }
  }
}


// ─── Icons (one stroke family, 24px grid) ──────────────────────────────────
const ICONS = {
  back: "M15 18l-6-6 6-6",
  prev: "M15 18l-6-6 6-6",
  next: "M9 18l6-6-6-6",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M19 12l-7 7-7-7",
  close: "M6 6l12 12M18 6L6 18",
  expand: "M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  comment: "M20 11.5a7.5 7.5 0 0 1-10.9 6.7L4 19.5l1.3-4.6A7.5 7.5 0 1 1 20 11.5z",
};
function Icon({ name, className = "icon" }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]}/></svg>;
}
function Logo() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="6" fill="var(--ink)"/>
      <path d="M16 7v7M9 14h14M9 14v11M23 14v11" stroke="var(--branch)" strokeWidth="2.5" fill="none" strokeLinecap="square"/>
    </svg>
  );
}

// ─── Seen-set (progress) ────────────────────────────────────────────────────
const SEEN_KEY = "fsq:seen";
function loadSeen() {
  try { const raw = localStorage.getItem(SEEN_KEY); if (raw) return new Set(JSON.parse(raw)); } catch {}
  return new Set();
}
function saveSeen(s) { try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s])); } catch {} }

// A reply counts as visited once you've descended into it (its kids were shown).
function wasVisited(node, seen) {
  return !!node?.kids?.some(k => seen.has(String(k)));
}

// ─── App ────────────────────────────────────────────────────────────────────
function App() {
  const [seen, setSeen] = useState(loadSeen);
  const [storyId, setStoryId] = useState(() => {
    try { const v = localStorage.getItem("fsq:storyId"); return v ? +v : null; } catch { return null; }
  });
  useEffect(() => {
    try {
      if (storyId) localStorage.setItem("fsq:storyId", String(storyId));
      else localStorage.removeItem("fsq:storyId");
    } catch {}
  }, [storyId]);

  // Opening a story pushes a history entry, so the phone's back gesture
  // returns to the library instead of leaving the site.
  useEffect(() => {
    const onPop = () => setStoryId(history.state?.triptik || null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const open = useCallback((id) => {
    try { history.pushState({ triptik: id }, ""); } catch {}
    setStoryId(id);
  }, []);
  const exit = useCallback(() => {
    if (history.state?.triptik) history.back();
    else setStoryId(null);
  }, []);

  if (!storyId) return <LibraryScreen onOpen={open} seen={seen} />;
  return <Navigator key={storyId} storyId={storyId} seen={seen} setSeen={setSeen} onExit={exit} />;
}

// ─── Library ────────────────────────────────────────────────────────────────
function LibraryScreen({ onOpen, seen }) {
  const [topIds, setTopIds] = useState(null);
  const [error, setError] = useState(null);
  const [selected, setSelected] = useState(-1);
  const rowRefs = useRef([]);
  const PAGE = 24;

  const load = useCallback(() => {
    setError(null);
    fetchTopStories()
      .then(ids => { setTopIds(ids.slice(0, PAGE)); prefetch(ids.slice(0, PAGE)); })
      .catch(setError);
  }, []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!topIds) return;
    const onKey = (e) => {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      const k = e.key.toLowerCase();
      if (["arrowdown", "j", "s"].includes(k)) {
        e.preventDefault();
        setSelected(s => Math.min(topIds.length - 1, s + 1));
      } else if (["arrowup", "k", "w"].includes(k)) {
        e.preventDefault();
        setSelected(s => Math.max(0, s - 1));
      } else if ((e.key === "Enter" || k === "arrowright" || k === "l") && selected >= 0) {
        e.preventDefault();
        onOpen(topIds[selected]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [topIds, selected, onOpen]);

  useEffect(() => {
    const el = rowRefs.current[selected];
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <main className="lib">
      <div className="lib-inner">
        <header className="lib-head">
          <div>
            <h1 className="wordmark"><Logo />triptik</h1>
            <p className="lib-sub">Top stories on Hacker News, one branch at a time.</p>
          </div>
          <div className="keys">
            <span><kbd>J</kbd><kbd>K</kbd> move</span>
            <span><kbd>Enter</kbd> open</span>
          </div>
        </header>

        {error && (
          <div className="err" role="alert">
            <strong>Couldn’t reach Hacker News.</strong>
            Check your connection, then try again.
            <div><button onClick={load}>Try again</button></div>
          </div>
        )}
        {!topIds && !error && <SkeletonRows />}
        {topIds && (
          <ol className="rows">
            {topIds.map((id, i) => (
              <li key={id}>
                <StoryRow
                  id={id} rank={i + 1}
                  selected={i === selected}
                  visited={seen.has(String(id))}
                  rowRef={el => { rowRefs.current[i] = el; }}
                  onHover={() => setSelected(i)}
                  onOpen={() => onOpen(id)}
                />
              </li>
            ))}
          </ol>
        )}
      </div>
    </main>
  );
}

function SkeletonRows() {
  return (
    <ol className="rows" aria-label="Loading stories">
      {Array.from({ length: 8 }).map((_, i) => (
        <li key={i} className="row" style={{ animationDelay: `${i * 80}ms` }}>
          <span className="skel" style={{ width: 14 }} />
          <span>
            <span className="skel" style={{ width: `${88 - (i % 3) * 14}%`, height: 15 }} />
            <span className="skel" style={{ width: "42%", marginTop: 10 }} />
          </span>
          <span />
        </li>
      ))}
    </ol>
  );
}

function StoryRow({ id, rank, selected, visited, rowRef, onHover, onOpen }) {
  const { item } = useItem(id);
  const n = item ? (item.descendants ?? (item.kids || []).length) || 0 : null;
  return (
    <button
      ref={rowRef}
      className={cls("row", selected && "sel", visited && "visited")}
      onClick={onOpen}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") onHover(); }}
    >
      <span className="row-rank num">{rank}</span>
      <span style={{ minWidth: 0 }}>
        {item ? (
          <>
            <span className="row-title">{item.title || "Untitled"}</span>
            <span className="row-meta num">
              <span>{plural(item.score || 0, "point", "points")}</span>
              <span className="dot">·</span><span>{item.by}</span>
              <span className="dot">·</span><span>{ago(item.time)}</span>
              {item.url && <><span className="dot">·</span><span className="dom">{domainOf(item.url)}</span></>}
            </span>
          </>
        ) : (
          <>
            <span className="skel" style={{ width: "80%", height: 15, marginTop: 3 }} />
            <span className="skel" style={{ width: "45%", marginTop: 10 }} />
          </>
        )}
      </span>
      <span className="row-count num" aria-label={n == null ? undefined : plural(n, "comment", "comments")}>
        <Icon name="comment" />{n ?? ""}
      </span>
    </button>
  );
}

function readJSON(key) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

function readProgress(seenCount, total) {
  const pct = total ? Math.min(100, Math.round((seenCount / total) * 100)) : 0;
  return { pct, pctLabel: pct === 0 && seenCount > 0 ? "<1" : pct };
}

// Map a keydown to a navigator command, or null when the key isn't ours.
const NAV_KEYS = {
  arrowdown: "descend", s: "descend", j: "descend", " ": "descend", enter: "descend",
  arrowup: "ascend", w: "ascend", k: "ascend", backspace: "ascend",
  arrowleft: "left", a: "left", h: "left",
  arrowright: "right", d: "right", l: "right",
  escape: "exit",
};
function navKeyCommand(e) {
  const tag = e.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return null;
  const k = e.key.toLowerCase();
  // Let buttons and links handle their own activation keys.
  if ((tag === "BUTTON" || tag === "A") && (k === "enter" || k === " ")) return null;
  return Object.hasOwn(NAV_KEYS, k) ? NAV_KEYS[k] : null;
}

// Mark the visible nodes as seen, both per thread (progress) and globally.
function addAll(prev, ids) {
  const next = new Set(prev);
  for (const id of ids) next.add(id);
  return next.size === prev.size ? prev : next;
}
function useMarkSeen(nodes, { storyId, threadKey, setThreadSeen, setSeen }) {
  const ids = nodes.filter(Boolean).map(n => String(n.id));
  const idsKey = ids.join(",");
  useEffect(() => {
    if (!ids.length) return;
    setThreadSeen(prev => {
      const next = addAll(prev, ids.filter(id => id !== String(storyId)));
      if (next !== prev) {
        try { localStorage.setItem(threadKey, JSON.stringify([...next])); } catch {}
      }
      return next;
    });
    setSeen(prev => {
      const next = addAll(prev, ids);
      if (next !== prev) saveSeen(next);
      return next;
    });
  }, [idsKey]);
}

// ─── Navigator ──────────────────────────────────────────────────────────────
// `path` is an array of HN ids: [storyId, commentId, ...] from root to current.
function Navigator({ storyId, seen, setSeen, onExit }) {
  const isMobile = useIsMobile();
  const PATH_KEY = `fsq:path:${storyId}`;
  const [path, setPath] = useState(() => readJSON(PATH_KEY) || [storyId]);
  useEffect(() => {
    try { localStorage.setItem(PATH_KEY, JSON.stringify(path)); } catch {}
  }, [path]);

  // Page: which pair of children of the current node we're showing.
  const [pageMap, setPageMap] = useState({});
  const pageKey = path.join(".");
  const page = pageMap[pageKey] || 0;
  const setPage = useCallback((p) => setPageMap(m => ({ ...m, [pageKey]: p })), [pageKey]);

  const [focus, setFocus] = useState("left");
  const [pressed, setPressed] = useState(null);
  useEffect(() => { setFocus("left"); setPressed(null); }, [pageKey]);

  // Comments seen in this thread, for the progress meter.
  const THREAD_KEY = `fsq:thread:${storyId}`;
  const [threadSeen, setThreadSeen] = useState(() => new Set(readJSON(THREAD_KEY) || []));
  const { item: story } = useItem(storyId);
  const { item: current } = useItem(path[path.length - 1]);
  const { item: parent }  = useItem(path.length > 1 ? path[path.length - 2] : null);

  const childIds = current?.kids || [];
  const pairStart = page * 2;
  const leftChildId  = childIds[pairStart] || null;
  const rightChildId = childIds[pairStart + 1] || null;
  const { item: leftChild }  = useItem(leftChildId);
  const { item: rightChild } = useItem(rightChildId);

  // Eagerly warm: the next pair, plus the focused child's first kids.
  useEffect(() => {
    prefetch([childIds[pairStart + 2], childIds[pairStart + 3]]);
    const focused = focus === "right" ? rightChild : leftChild;
    if (focused?.kids) prefetch(focused.kids.slice(0, 2));
  }, [childIds, pairStart, focus, leftChild, rightChild]);

  useMarkSeen([current, leftChild, rightChild, parent], { storyId, threadKey: THREAD_KEY, setThreadSeen, setSeen });

  // Animation flag.
  const [anim, setAnim] = useState(null);
  const animKey = `${pageKey}:${page}`;
  useEffect(() => {
    if (!anim) return;
    const t = setTimeout(() => setAnim(null), 450);
    return () => clearTimeout(t);
  }, [animKey]);

  // ─── Navigation ──────────────────────────────────────────────────────────
  const descendInto = useCallback((childId) => {
    if (!childId) return;
    setAnim("down");
    setPressed(null);
    setPath(p => [...p, childId]);
  }, []);
  const descendFocused = useCallback(() => {
    descendInto(focus === "right" ? rightChildId : leftChildId);
  }, [descendInto, focus, leftChildId, rightChildId]);

  const ascend = useCallback(() => {
    if (path.length <= 1) return;
    setAnim("up");
    setPath(p => p.slice(0, -1));
  }, [path]);

  const maxPage = Math.max(0, Math.ceil(childIds.length / 2) - 1);
  const pagePrev = useCallback(() => {
    if (page <= 0) return;
    setAnim("pageL"); setPage(page - 1); setFocus("left");
  }, [page, setPage]);
  const pageNext = useCallback(() => {
    if (page >= maxPage) return;
    setAnim("pageR"); setPage(page + 1); setFocus("left");
  }, [page, maxPage, setPage]);

  // Keyboard ← → walk focus across the pair before paging.
  const goLeft = useCallback(() => {
    if (focus === "right") { setFocus("left"); return; }
    if (page > 0) {
      setAnim("pageL"); setPage(page - 1);
      setFocus(childIds[(page - 1) * 2 + 1] ? "right" : "left");
    }
  }, [focus, page, setPage, childIds]);
  const goRight = useCallback(() => {
    if (focus === "left" && rightChildId) { setFocus("right"); return; }
    pageNext();
  }, [focus, rightChildId, pageNext]);

  // Esc twice within a second leaves the thread (one stray Esc shouldn't).
  const lastExitRef = useRef(0);
  const [exitHint, setExitHint] = useState(false);
  const exitTimerRef = useRef(null);
  const guardedExit = useCallback(() => {
    const now = Date.now();
    const dt = now - lastExitRef.current;
    lastExitRef.current = now;
    if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    if (dt < 1000 && dt > 50) { setExitHint(false); onExit(); return; }
    setExitHint(true);
    exitTimerRef.current = setTimeout(() => setExitHint(false), 1100);
  }, [onExit]);

  const [preview, setPreview] = useState(null);

  useEffect(() => {
    const actions = { exit: guardedExit, descend: descendFocused, ascend, left: goLeft, right: goRight };
    const onKey = (e) => {
      if (preview) return; // the sheet handles its own keys
      const action = actions[navKeyCommand(e)];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [descendFocused, ascend, goLeft, goRight, guardedExit, preview]);

  // Horizontal swipe anywhere pages sibling pairs. Vertical gestures belong
  // to the panels (scrolling; swipe down on the parent climbs).
  const touchRef = useRef(null);
  const onTouchStart = (e) => {
    if (e.target.closest("pre, .trail")) { touchRef.current = null; return; }
    const t = e.touches[0];
    touchRef.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e) => {
    const s = touchRef.current; if (!s) return;
    touchRef.current = null;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
    if (dx < 0) pageNext(); else pagePrev();
  };

  const jumpTo = useCallback((newPath) => {
    setAnim(newPath.length < path.length ? "up" : "down");
    setPath(newPath);
  }, [path.length]);

  const totalComments = story?.descendants || 0;
  const { pct, pctLabel } = readProgress(threadSeen.size, totalComments);
  const hot = isMobile ? pressed : focus;

  return (
    <div className="nav" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <Lineage path={path} onJump={jumpTo} onExit={onExit} armed={exitHint} />

      <div key={animKey} className={cls("stage", anim && `a-${anim}`)}>
        <ParentSlot isMobile={isMobile} canAscend={path.length > 1} onAscend={ascend}>
          <ParentEntry node={current} />
        </ParentSlot>

        <div aria-hidden="true" className={cls(
          "fork",
          !childIds.length && "none",
          hot === "left" && leftChildId && "l",
          hot === "right" && rightChildId && "r",
        )}>
          <i className="stem" />
          <i className={cls("bar-l", !leftChildId && "off")} />
          <i className={cls("drop-l", !leftChildId && "off")} />
          <i className={cls("bar-r", !rightChildId && "off")} />
          <i className={cls("drop-r", !rightChildId && "off")} />
        </div>

        {[["left", leftChildId, leftChild, pairStart], ["right", rightChildId, rightChild, pairStart + 1]].map(([side, id, node, idx]) => (
          <ChildSlot key={side} side={side} isMobile={isMobile}
            onHover={() => id && setFocus(side)}
            onPress={(on) => setPressed(on ? side : null)}
            onLongPress={node ? () => setPreview(node) : null}
          >
            {id ? (
              <ChildEntry
                node={node} hot={hot === side} isMobile={isMobile}
                visited={wasVisited(node, seen)}
                order={idx + 1} total={childIds.length}
                onDescend={() => descendInto(id)}
                onExpand={node ? () => setPreview(node) : null}
              />
            ) : (
              <EmptySlot side={side} current={current} isRoot={path.length === 1}
                         hasLeft={!!leftChildId} count={childIds.length} />
            )}
          </ChildSlot>
        ))}
      </div>

      <footer className="strip">
        <button className="btn up" onClick={ascend} disabled={path.length <= 1}>
          <Icon name="up" />Up
        </button>
        <Pager pairStart={pairStart} total={childIds.length}
               canPrev={page > 0} canNext={page < maxPage}
               onPrev={pagePrev} onNext={pageNext} />
        <div style={{ justifySelf: "end", display: "flex", alignItems: "center", gap: 24 }}>
          <div className="keys nav-keys">
            <span><kbd>↓</kbd> open</span>
            <span><kbd>↑</kbd> up</span>
            <span><kbd>←</kbd><kbd>→</kbd> replies</span>
            <span><kbd>Esc</kbd> library</span>
          </div>
          <div className="progress num" title={`${threadSeen.size} of ${totalComments} comments seen`}>
            <span>{pctLabel}%<small> read</small></span>
            <div className="meter"><span style={{ width: `${pct}%` }} /></div>
          </div>
        </div>
      </footer>

      {exitHint && <output className="exit-tip">Press Esc again to leave</output>}

      {preview && (
        <PreviewSheet node={preview}
          onClose={() => setPreview(null)}
          onOpen={() => { const id = preview.id; setPreview(null); descendInto(id); }} />
      )}
    </div>
  );
}

function emptySlotText({ side, current, isRoot, hasLeft, count }) {
  if (side === "left") {
    if (!current) return "";
    return isRoot ? "No comments yet" : "No replies to this comment";
  }
  if (!hasLeft) return null;
  return count === 1 ? "Only one reply" : "End of replies";
}
function EmptySlot(props) {
  const text = emptySlotText(props);
  if (text === null) return <div style={{ flex: 1 }} />;
  return <div className="entry empty">{text}</div>;
}

// ─── Lineage bar ────────────────────────────────────────────────────────────
function Lineage({ path, onJump, onExit, armed }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [path.length]);
  return (
    <header className="lineage">
      <button className={cls("home", armed && "armed")} onClick={onExit}>
        <Icon name="back" />Library
      </button>
      <nav className="trail" ref={ref} aria-label="Thread path">
        {path.map((id, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span className="gen-link" aria-hidden="true" />}
            <Gen id={id} isStory={i === 0} isLast={i === path.length - 1}
                 onClick={() => onJump(path.slice(0, i + 1))} />
          </React.Fragment>
        ))}
      </nav>
    </header>
  );
}
function Gen({ id, isStory, isLast, onClick }) {
  const { item } = useItem(id);
  let label = "…";
  if (isStory) label = "Story";
  else if (item) label = item.by || "deleted";
  return (
    <button className={cls("gen", isLast ? "here" : "link")} disabled={isLast} onClick={onClick}
            aria-current={isLast ? "location" : undefined}>
      {label}
    </button>
  );
}

// ─── Pager ──────────────────────────────────────────────────────────────────
function Pager({ pairStart, total, canPrev, canNext, onPrev, onNext }) {
  const from = pairStart + 1, to = Math.min(total, pairStart + 2);
  return (
    <fieldset className="pager" aria-label="Sibling replies">
      <button className="btn" onClick={onPrev} disabled={!canPrev} aria-label="Previous two replies">
        <Icon name="prev" />
      </button>
      <div className="pager-label num" aria-live="polite">
        {total ? <><b>{from === to ? from : `${from}–${to}`}</b>of {total}</> : <b>0</b>}
      </div>
      <button className="btn" onClick={onNext} disabled={!canNext} aria-label="Next two replies">
        <Icon name="next" />
      </button>
    </fieldset>
  );
}

// ─── Slots ──────────────────────────────────────────────────────────────────
// Parent slot: on touch, swipe-down climbs, but only when the panel is
// scrolled to its top (so in-panel scrolling never gets hijacked).
function ParentSlot({ children, isMobile, canAscend, onAscend }) {
  const startRef = useRef(null);
  const ref = useRef(null);
  const atTop = () => {
    const scroller = ref.current?.querySelector('[data-cell-body="1"]');
    return !scroller || scroller.scrollTop <= 0;
  };
  const handlers = isMobile ? {
    onTouchStart: (e) => {
      const t = e.touches[0];
      startRef.current = { x: t.clientX, y: t.clientY, atTop: atTop() };
    },
    onTouchEnd: (e) => {
      const s = startRef.current; if (!s) return;
      startRef.current = null;
      if (!canAscend || !s.atTop) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (dy > 60 && Math.abs(dy) > Math.abs(dx) * 1.4 && atTop()) onAscend();
    },
  } : {};
  return <div ref={ref} className="slot parent" {...handlers}>{children}</div>;
}

// Child slot: press lights the branch; long-press opens the preview sheet.
function ChildSlot({ children, isMobile, onHover, onPress, onLongPress }) {
  const timerRef = useRef(null);
  const startRef = useRef(null);
  const firedRef = useRef(false);
  const cancel = () => { clearTimeout(timerRef.current); timerRef.current = null; };

  const handlers = isMobile ? {
    onTouchStart: (e) => {
      const t = e.touches[0];
      startRef.current = { x: t.clientX, y: t.clientY };
      firedRef.current = false;
      onPress(true);
      cancel();
      if (onLongPress) timerRef.current = setTimeout(() => {
        firedRef.current = true;
        onPress(false);
        try { navigator.vibrate?.(12); } catch {}
        onLongPress();
      }, 480);
    },
    onTouchMove: (e) => {
      const s = startRef.current; if (!s) return;
      const t = e.touches[0];
      if (Math.hypot(t.clientX - s.x, t.clientY - s.y) > 10) { cancel(); onPress(false); }
    },
    onTouchEnd: () => { cancel(); onPress(false); },
    onTouchCancel: () => { cancel(); onPress(false); },
    onContextMenu: (e) => e.preventDefault(),
    onClickCapture: (e) => {
      if (firedRef.current) { e.stopPropagation(); e.preventDefault(); firedRef.current = false; }
    },
  } : {};

  return (
    <div className="slot child" onMouseEnter={onHover} {...handlers}>
      {children}
    </div>
  );
}

// ─── Entries ────────────────────────────────────────────────────────────────
function EntryHead({ node, aside, children }) {
  return (
    <div className="entry-head">
      {node ? (
        <>
          <span className="by">{node.by || "[deleted]"}</span>
          <span className="num">{relTime(node.time)}</span>
        </>
      ) : <span className="skel" style={{ width: 90, marginTop: 2 }} />}
      {aside && <span className="aside num">{aside}</span>}
      {children}
    </div>
  );
}

function NodeText({ node }) {
  if (!node) {
    return (
      <div aria-label="Loading">
        {[100, 94, 97, 60].map((w, i) => (
          <span key={i} className="skel" style={{ width: `${w}%`, marginTop: i ? 9 : 4 }} />
        ))}
      </div>
    );
  }
  if (node.deleted) return <p className="muted" style={{ margin: 0 }}>Comment deleted.</p>;
  if (node.dead) return <p className="muted" style={{ margin: 0 }}>Comment flagged.</p>;
  return <HNText html={node.text} />;
}

function ParentEntry({ node }) {
  const isStory = node && node.type !== "comment";
  const n = node ? (node.kids || []).length : 0;
  return (
    <div className="entry parent-entry">
      {!isStory && <EntryHead node={node} aside={node ? plural(n, "reply", "replies") : null} />}
      <div className="entry-body" data-cell-body="1">
        {isStory ? <StoryBody node={node} /> : <NodeText node={node} />}
      </div>
    </div>
  );
}

function ChildEntry({ node, hot, isMobile, visited, order, total, onDescend, onExpand }) {
  const n = node ? (node.kids || []).length : 0;
  // The footer <button> is the keyboard and screen-reader control. Clicking
  // anywhere else on the card is a redundant pointer shortcut for it.
  return (
    <div className={cls("entry child", hot && "hot")} onClick={onDescend}>{/* NOSONAR: redundant pointer target */}
      <EntryHead node={node} aside={!isMobile ? `${order} of ${total}` : null}>
        {isMobile && onExpand && (
          <button className="up-hint" style={{ marginLeft: "auto" }} aria-label="Read full width"
                  onClick={(e) => { e.stopPropagation(); onExpand(); }}
                  onTouchStart={stop}>
            <Icon name="expand" className="icon sm" />
          </button>
        )}
      </EntryHead>
      <div className="entry-body" data-cell-body="1">
        <NodeText node={node} />
      </div>
      <button type="button" className={cls("entry-foot", node && !n && "leaf")}
              onClick={(e) => { e.stopPropagation(); onDescend(); }}
              aria-label={node ? `Open reply ${order} of ${total}, by ${node.by || "deleted"}` : undefined}>
        <EntryFoot node={node} n={n} visited={visited} />
      </button>
    </div>
  );
}

function EntryFoot({ node, n, visited }) {
  if (!node) return <span className="skel" style={{ width: 70 }} />;
  if (!n) return <span>No replies</span>;
  return (
    <>
      <span className="num">{plural(n, "reply", "replies")}{visited && <span className="seen"> · seen</span>}</span>
      <Icon name="down" className="icon sm" />
    </>
  );
}

function StoryBody({ node }) {
  return (
    <div className="story">
      <h1 className="story-title">{node.title}</h1>
      {node.url && (
        <a className="story-link" href={node.url} target="_blank" rel="noreferrer noopener" onClick={stop}>
          <span>{domainOf(node.url)}</span><Icon name="external" className="icon sm" />
        </a>
      )}
      <div className="story-meta num">
        <span>{plural(node.score || 0, "point", "points")}</span><span>·</span>
        <span>{node.by}</span><span>·</span>
        <span>{ago(node.time)}</span><span>·</span>
        <span>{plural(node.descendants ?? 0, "comment", "comments")}</span>
      </div>
      {node.text && <div className="story-text"><HNText html={node.text} /></div>}
    </div>
  );
}

// ─── Preview sheet (long-press or expand) ───────────────────────────────────
function PreviewSheet({ node, onClose, onOpen }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  const n = (node.kids || []).length;
  // Escape closes the modal natively; the "close" event syncs our state.
  return (
    <dialog ref={ref} className="sheet-dialog" aria-label={`Reply by ${node.by || "deleted"}`}
            onClose={onClose} onTouchStart={stop} onTouchEnd={stop}>
      <div className="sheet">
        <div className="sheet-grip" aria-hidden="true" />
        <div className="sheet-head">
          <span className="by">{node.by || "[deleted]"}</span>
          <span className="num">{ago(node.time)}</span>
          <button className="btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="sheet-body"><NodeText node={node} /></div>
        <div className="sheet-foot">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn primary" onClick={onOpen} disabled={!n}>
            {n ? `Open ${plural(n, "reply", "replies")}` : "No replies"}
          </button>
        </div>
      </div>
      {/* Tapping outside the sheet closes it. Last in order so it never takes initial focus. */}
      <button type="button" className="sheet-scrim" tabIndex={-1} aria-label="Close preview" onClick={onClose} />
    </dialog>
  );
}

// ─── Mount ──────────────────────────────────────────────────────────────────
const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);
