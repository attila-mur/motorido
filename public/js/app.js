import { loadForecast, loadHungarian, loadMeasurements, loadModels, searchPlaces } from './data.js';
import { clock, makePlan } from './plan.js';
import { buildSeries, distanceKm, joinModels } from './series.js';
import { filmControls } from './film.js';
import { RATINGS, soilState } from './verdict.js';

const BUDAPEST = { name: 'Budapest', county: 'Budapest', lat: 47.4979, lon: 19.0402, elevation: 105 };
const film = filmControls(document);
const REFRESH_MS = 15 * 60 * 1000;
const $ = (id) => document.getElementById(id);

const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(`motorido:${key}`)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(`motorido:${key}`, JSON.stringify(value)); } catch { /* private mode */ } },
};

const state = {
  place: store.get('place') ?? BUDAPEST,
  mode: location.hash === '#terep' ? 'trail' : location.hash === '#aszfalt' ? 'road' : store.get('mode') ?? 'road',
  weather: null,
  loadedAt: 0,
};

const mm = (v) => (v < 0.1 ? 'nem esett' : `${v < 10 ? v.toFixed(1).replace('.', ',') : Math.round(v)} mm`);
const time = (t) => new Date(t * 1000).toLocaleTimeString('hu-HU', { timeZone: 'Europe/Budapest', hour: 'numeric', minute: '2-digit' });

/** Stops short word pairs from being split across lines. */
const keepTogether = (text) => text.replace(/ az (?=\p{L}+)/gu, ' az\u00a0');

const BAR = 10;
/** Slanted segments, filled up to how good the conditions are. */
const fill = (node, lit) => node.replaceChildren(...Array.from({ length: BAR }, (_, i) => el('i', { className: i < lit ? 'on' : '' })));

function say(text, verdict = null) {
  $('sentence').textContent = keepTogether(text);
  $('rating').textContent = verdict?.rating ?? '';
  fill($('gauge'), verdict?.bar ?? 0);
}

const SOIL_NAMES = { snow: 'havas', frozen: 'fagyott', deep: 'mély sár', muddy: 'sáros', damp: 'helyenként sáros', dusty: 'száraz, poros', ideal: 'jól tapad' };

function facts(w, mode, factors) {
  const has = (...keys) => factors.some((x) => keys.includes(x.key));
  const icy = factors.some((x) => x.key === 'road' && x.pen >= 100);
  const road = has('snow') ? 'havas' : icy ? 'jeges' : w.film > 0.1 ? 'vizes' : w.film > 0.04 ? 'nyirkos' : has('road') ? 'száraz, hideg' : w.rain >= 0.1 ? 'még száraz' : 'száraz';
  const rain = has('thunder') ? 'zivatar' : has('ice') ? 'ónos eső' : w.rain >= 0.1 ? mm(w.rain) : w.prob >= 20 ? `${w.prob}% esély` : 'nem várható';
  const vis = w.vis == null ? 'nincs adat' : w.vis >= 10000 ? 'jó' : w.vis >= 1000 ? `${Math.round(w.vis / 1000)} km` : `${Math.round(w.vis / 50) * 50} m`;
  const light = !w.dark ? ['Napnyugta', time(w.sunset)] : w.sunrise ? ['Napkelte', time(w.sunrise)] : ['Világosság', 'sötét'];
  return [
    ['temp', 'Hőmérséklet', `${Math.round(w.temp)} °C`],
    ['rain', 'Eső', rain],
    mode === 'road' ? ['road', 'Út', road] : ['ground', 'Talaj', SOIL_NAMES[soilState(w)]],
    ['rain72', 'Eső 3 nap alatt', mm(w.rain72)],
    ['wind', 'Széllökés', `${Math.round(w.gust ?? 0)} km/h`],
    ['vis', 'Látótávolság', vis],
    ['sun', 'Napsütés', w.sunHours == null ? 'nincs adat' : w.sunHours < 0.1 ? 'nincs' : `${w.sunHours.toFixed(1).replace('.', ',')} óra`],
    ['light', ...light],
  ];
}

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

function render() {
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode)));
  $('place-name').textContent = state.place.name;
  film.show(state.mode);
  if (!state.weather) return;

  const { series, met, forecasts } = state.weather;
  const plan = makePlan(series, state.mode, { met, county: state.place.county, now: Date.now() / 1000 });
  if (!plan) return fail();

  const { verdict, window: w } = plan;
  document.documentElement.dataset.level = verdict.level;
  document.querySelector('.verdict').setAttribute('aria-busy', 'false');
  $('conditions').hidden = false;
  say(verdict.text, verdict);
  $('hint').textContent = plan.hint ?? '';
  $('retry').hidden = true;

  $('facts').replaceChildren(...facts(w, state.mode, verdict.factors).map(([key, label, value]) => {
    const grade = verdict.grades[key];
    const card = el('div', {}, el('dt', { textContent: label }), el('dd', {}, value));
    if (grade != null) {
      card.dataset.level = grade;
      card.lastChild.append(el('span', { className: 'sr-only', textContent: ` (${RATINGS[grade]})` }));
    }
    return card;
  }));

  $('alerts').replaceChildren(...plan.warnings.map((x) =>
    el('p', { className: 'alert' }, el('strong', { textContent: `HungaroMet, ${x.active ? 'riasztás' : 'figyelmeztetés mára'}` }), x.text)));

  const options = [['Ma később', plan.laterToday], ['Holnap', plan.days[0]], ['Holnapután', plan.days[1]]].filter(([, o]) => o);
  $('days').replaceChildren(...options.map(([label, o]) => {
    const gauge = el('div', { className: 'gauge', role: 'img', ariaLabel: `Körülmények: ${o.verdict.rating}` });
    fill(gauge, o.verdict.bar);
    const row = el('li', {}, el('span', { textContent: `${label}, ${clock(o.from)}–${clock(o.until)} óra` }), gauge, el('b', { textContent: o.verdict.text }));
    row.dataset.level = o.verdict.level;
    return row;
  }));

  $('source').textContent = series.measuredHours && series.station
    ? `Mért adatok ${series.station.name} állomásról és környékéről, ${time(met.observed)}-kor.`
    : 'Most nincs friss mérés a közelből, ez modellszámítás.';
  $('models').textContent = forecasts.length ? `Előrejelzés: ${forecasts.join(' és ')}.` : '';
  $('details').hidden = false;
}

function fail() {
  delete document.documentElement.dataset.level;
  document.querySelector('.verdict').setAttribute('aria-busy', 'false');
  say('Nem értem el az időjárási adatokat.');
  $('conditions').hidden = true;
  $('hint').textContent = 'Nézd meg, van-e internetkapcsolatod.';
  $('retry').hidden = false;
  $('details').hidden = true;
}

let request = 0;
async function load() {
  const id = ++request;
  const { place } = state;
  try {
    const [om, met, models, hungarian] = await Promise.all([loadForecast(place), loadMeasurements(), loadModels(place), loadHungarian(place)]);
    if (id !== request) return;
    state.weather = { series: buildSeries(om, met, place, Date.now() / 1000, joinModels(models, hungarian)), met, forecasts: [hungarian && 'a magyar AROME', models && `${models.list.length} európai modell`].filter(Boolean) };
    state.loadedAt = Date.now();
    render();
  } catch (error) {
    console.error(error);
    if (id === request) fail();
  }
}

function choose(place) {
  state.place = place;
  state.weather = null;
  store.set('place', place);
  $('picker').close();
  delete document.documentElement.dataset.level;
  document.querySelector('.verdict').setAttribute('aria-busy', 'true');
  say('Egy pillanat…');
  $('conditions').hidden = false;
  $('hint').textContent = '';
  $('details').hidden = true;
  render();
  load();
}

document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  state.mode = b.dataset.mode;
  store.set('mode', state.mode);
  history.replaceState(null, '', state.mode === 'trail' ? '#terep' : '#aszfalt');
  render();
}));

window.addEventListener('hashchange', () => {
  state.mode = location.hash === '#terep' ? 'trail' : 'road';
  render();
});

$('retry').addEventListener('click', load);
$('place').addEventListener('click', () => {
  $('search').value = '';
  $('results').replaceChildren();
  $('picker-note').textContent = '';
  $('picker').showModal();
  $('search').focus();
});

let typing;
let lookup = 0;
$('search').addEventListener('input', () => {
  clearTimeout(typing);
  const id = ++lookup;
  const name = $('search').value.trim();
  if (name.length < 2) return $('results').replaceChildren();
  typing = setTimeout(async () => {
    try {
      const places = await searchPlaces(name);
      if (id !== lookup) return;
      $('picker-note').textContent = places.length ? '' : 'Nincs ilyen magyar település.';
      $('results').replaceChildren(...places.map((p) => {
        const b = el('button', { type: 'button' }, p.name, el('small', { textContent: p.county === p.name ? '' : p.county }));
        b.addEventListener('click', () => choose(p));
        return el('li', {}, b);
      }));
    } catch {
      if (id === lookup) $('picker-note').textContent = 'A keresés most nem működik, próbáld újra.';
    }
  }, 250);
});
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('results').querySelector('button')?.click();
});

$('locate').addEventListener('click', () => {
  const note = $('picker-note');
  if (!navigator.geolocation) return void (note.textContent = 'A böngésződ nem ad helyadatot, keress rá a településre.');
  note.textContent = 'Kereslek…';
  navigator.geolocation.getCurrentPosition(async ({ coords }) => {
    const here = { lat: coords.latitude, lon: coords.longitude };
    const met = state.weather?.met ?? (await loadMeasurements());
    const nearest = met?.stations.map((s) => ({ s, km: distanceKm(here, s) })).sort((a, b) => a.km - b.km)[0];
    if (nearest ? nearest.km > 40 : here.lat < 45.7 || here.lat > 48.6 || here.lon < 16.1 || here.lon > 22.9) {
      note.textContent = 'A Motoridő csak Magyarországon működik, keress rá egy hazai településre.';
      return;
    }
    choose({ ...here, name: 'Jelenlegi helyem', county: nearest?.s.county ?? null });
  }, () => {
    note.textContent = 'Nem kaptam helyadatot, keress rá a településre.';
  }, { timeout: 10000, maximumAge: 600000 });
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() - state.loadedAt > REFRESH_MS) load();
});
setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);

render();
load();
