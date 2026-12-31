// Slow background footage: each mode cycles through its own clips. Decoration only, the page works without it.
const KEY = 'motorido:film';
const CLIPS = 4;
const FADE = 1.2; // seconds, matches the CSS transition

export function filmControls(root) {
  const screens = [...root.querySelectorAll('.film video')];
  const toggle = root.getElementById('film-toggle');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const tall = matchMedia('(max-aspect-ratio: 1/1)');
  const saver = navigator.connection?.saveData === true;
  // Start each visit on a different clip, then keep the order.
  const turn = { road: Math.floor(Math.random() * CLIPS), trail: Math.floor(Math.random() * CLIPS) };
  let mode = null;
  let front = 0;
  let failures = 0;
  let wanted = true;
  try { wanted = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }

  const moving = () => wanted && !calm.matches && !saver;
  const path = (n) => `media/${mode}-${n + 1}-${tall.matches ? 'tall' : 'wide'}`;
  const start = (video) => video.play().catch(() => { /* autoplay refused: the still stays */ });

  function load(video, n) {
    video.poster = `${path(n)}.jpg`;
    if (moving()) video.src = `${path(n)}.mp4`;
    else video.removeAttribute('src');
    video.load();
  }

  /** Puts the mode's current clip on the hidden screen and fades over to it. */
  function cut() {
    const old = screens[front];
    front = 1 - front;
    const next = screens[front];
    if (next.dataset.clip !== path(turn[mode]) || (moving() && !next.src)) load(next, turn[mode]);
    delete next.dataset.clip;
    next.classList.add('on');
    old.classList.remove('on');
    if (!moving()) return void old.pause();
    if (next.currentTime) next.currentTime = 0;
    start(next);
  }

  /** Fetches the following clip once the visible one runs, so the change has no gap. */
  function prepare() {
    const spare = screens[1 - front];
    const n = (turn[mode] + 1) % CLIPS;
    if (spare.dataset.clip === path(n)) return;
    load(spare, n);
    spare.dataset.clip = path(n);
  }

  for (const video of screens) {
    video.addEventListener('timeupdate', () => {
      if (video !== screens[front] || !moving()) return;
      if (video.currentTime > FADE + 1) prepare();
      if (video.duration - video.currentTime > FADE) return;
      const spare = screens[1 - front];
      // Slow connection: replay this clip rather than fade to one that is not ready.
      if (spare.dataset.clip && spare.readyState >= 3) {
        turn[mode] = (turn[mode] + 1) % CLIPS;
        cut();
      }
    });
    video.addEventListener('playing', () => { failures = 0; });
    // A clip that will not load is skipped, unless they all fail.
    video.addEventListener('error', () => {
      if (video !== screens[front] || !video.src || ++failures >= CLIPS) return;
      turn[mode] = (turn[mode] + 1) % CLIPS;
      cut();
    });
    video.addEventListener('ended', () => {
      if (video !== screens[front] || !moving()) return;
      video.currentTime = 0;
      start(video);
    });
  }

  function label() {
    toggle.hidden = calm.matches || saver;
    toggle.textContent = wanted ? 'Videó leállítása' : 'Videó indítása';
  }

  toggle.addEventListener('click', () => {
    wanted = !wanted;
    try { localStorage.setItem(KEY, wanted ? 'on' : 'off'); } catch { /* private mode */ }
    label();
    if (!wanted) screens.forEach((v) => v.pause());
    else if (screens[front].src) start(screens[front]);
    else cut();
  });
  calm.addEventListener('change', () => { label(); if (mode) cut(); });
  tall.addEventListener('change', () => { if (mode) cut(); });
  label();

  return { show(next) { if (next !== mode) { mode = next; cut(); } } };
}
