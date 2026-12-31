// Slow background footage, one loop per mode. Decoration only: the page works without it.
const KEY = 'motorido:film';

export function filmControls(root) {
  const films = [...root.querySelectorAll('[data-film]')];
  const toggle = root.getElementById('film-toggle');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const saver = navigator.connection?.saveData === true;
  let mode = null;
  let wanted = true;
  try { wanted = localStorage.getItem(KEY) !== 'off'; } catch { /* private mode */ }

  function update() {
    const moving = wanted && !calm.matches && !saver;
    for (const video of films) {
      const name = video.dataset.film;
      const active = name === mode;
      video.classList.toggle('on', active);
      if (active && !video.poster) video.poster = `media/${name}.jpg`;
      if (active && moving) {
        if (!video.src) video.src = `media/${name}.mp4`;
        video.play().catch(() => { /* autoplay refused: the still stays */ });
      } else {
        video.pause();
      }
    }
    toggle.hidden = calm.matches || saver;
    toggle.textContent = wanted ? 'Videó leállítása' : 'Videó indítása';
  }

  toggle.addEventListener('click', () => {
    wanted = !wanted;
    try { localStorage.setItem(KEY, wanted ? 'on' : 'off'); } catch { /* private mode */ }
    update();
  });
  calm.addEventListener('change', update);
  // Fetch the other still early, so switching modes never flashes black.
  addEventListener('load', () => films.forEach((v) => { v.poster ||= `media/${v.dataset.film}.jpg`; }));

  return { show(next) { if (next !== mode) { mode = next; update(); } } };
}
