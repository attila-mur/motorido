// The heart of the app: turns a described time window into a sentence.
// Every factor gets a penalty. The worst one counts in full, the rest by half.

export const LEVEL = { NO: 0, RATHER_NOT: 1, YES_BUT: 2, GO: 3 };

const any = (codes, list) => codes.some((c) => list.includes(c));
const THUNDER = [95, 96, 99];
const FREEZING = [56, 57, 66, 67];
const SNOW = [71, 73, 75, 77, 85, 86];

/** Picks the first [limit, result] pair whose limit is above the value. */
const below = (value, steps) => steps.find(([limit]) => value < limit)?.[1] ?? null;

/** [penalty, said about now, said about later] */
const f = (key, parts) => parts && { key, pen: parts[0], now: parts[1], later: parts[2] };

function rainFactor(w, pens) {
  const [chance, drizzle, steady, heavy] = pens;
  if (w.rainPeak >= 4 || w.rain >= 8) return f('rain', [heavy, 'szakad az eső', 'szakadni fog az eső']);
  if (w.rainPeak >= 0.5) return f('rain', [steady, 'esik', 'esni fog']);
  if (w.rainPeak >= 0.1) return f('rain', [drizzle, 'szemerkélhet az eső', 'szemerkélhet az eső']);
  if (w.prob >= 50) return f('rain', [chance, 'eleredhet az eső', 'eleredhet az eső']);
  if (w.prob >= 30 && chance > 10) return f('rain', [chance / 2, 'kis eséllyel eleredhet az eső', 'kis eséllyel eleredhet az eső']);
  return null;
}

function isIcy(w) {
  const ground = w.ground ?? w.tempMin;
  return any(w.codes, FREEZING) || (w.film > 0.05 && w.tempMin <= 1.5 && ground <= 0.5);
}

// Strict on purpose: the riders are fast, so grip, wind and sight have to be better than for touring.
function roadFactors(w) {
  const out = [];
  out.push(f('temp', below(w.temp, [
    [0, [100, 'fagy van', 'fagy lesz']],
    [5, [60, 'nagyon hideg van', 'nagyon hideg lesz']],
    [10, [35, 'hideg van', 'hideg lesz']],
    [13, [16, 'hűvös van', 'hűvös lesz']],
    [16, [9, 'hűvös van', 'hűvös lesz']],
    [32, null],
    [35, [12, 'meleg van', 'meleg lesz']],
    [38, [35, 'nagy a hőség', 'nagy lesz a hőség']],
    [Infinity, [60, 'extrém a hőség', 'extrém lesz a hőség']],
  ])));

  const rain = rainFactor(w, [30, 45, 70, 100]);
  out.push(rain);
  if (any(w.codes, THUNDER)) out.push(f('thunder', [90, 'zivatar várható', 'zivatar várható']));
  if (any(w.codes, SNOW) || w.snow >= 0.01) out.push(f('snow', [100, 'havas az út', 'havas lehet az út']));
  if (isIcy(w)) out.push(f('road', [100, 'jeges lehet az út', 'jeges lehet az út']));
  else if (w.film > 0.1 && !(rain && rain.pen >= 45)) out.push(f('road', [45, 'vizes az út', 'vizes lehet az út']));
  else if (w.film > 0.04 && !(rain && rain.pen >= 45)) out.push(f('road', [25, 'nyirkos az út', 'nyirkos lehet az út']));
  else if (w.temp >= 13 && w.ground != null && w.ground < 10) out.push(f('road', [20, 'hideg az aszfalt', 'hideg lesz az aszfalt']));

  out.push(f('wind', below(w.gust ?? 0, [
    [30, null],
    [40, [14, 'fúj a szél', 'fújni fog a szél']],
    [50, [35, 'erős a szél', 'erős lesz a szél']],
    [65, [65, 'viharos a szél', 'viharos lesz a szél']],
    [Infinity, [100, 'veszélyesen erős a szél', 'veszélyesen erős lesz a szél']],
  ])));
  out.push(f('vis', below(w.vis ?? 99999, [
    [200, [100, 'sűrű köd van', 'sűrű köd lehet']],
    [1000, [70, 'köd van', 'köd lehet']],
    [3000, [30, 'párás a levegő', 'párás lesz a levegő']],
    [Infinity, null],
  ])));
  if (w.dark) out.push(f('light', [40, 'sötét van', 'sötét lesz']));
  else if (w.daylightLeft < 1.5) out.push(f('light', [14, 'hamar sötétedik', 'hamar sötétedik']));
  return out;
}

export function soilState(w) {
  if (w.snow >= 0.02) return 'snow';
  if ((w.ground6 ?? 5) < -0.3 && (w.ground ?? 5) < 0.3) return 'frozen';
  if (w.mud >= 22) return 'deep';
  if (w.mud >= 12) return 'muddy';
  if (w.mud >= 6) return 'damp';
  if (w.mud < 1.5 && w.temp > 15) return 'dusty';
  return 'ideal';
}

const SOIL = {
  snow: [35, 'havas a talaj', 'havas lesz a talaj'],
  frozen: [25, 'fagyott a talaj', 'fagyott lesz a talaj'],
  deep: [38, 'mély a sár', 'mély lesz a sár'],
  muddy: [25, 'sáros a talaj', 'sáros lesz a talaj'],
  damp: [11, 'helyenként sáros a talaj', 'helyenként sáros lesz a talaj'],
  dusty: [6, 'porzik a talaj', 'porzani fog a talaj'],
  ideal: null,
};

function trailFactors(w) {
  const out = [];
  out.push(f('temp', below(w.temp, [
    [-8, [60, 'kemény fagy van', 'kemény fagy lesz']],
    [0, [28, 'fagy van', 'fagy lesz']],
    [5, [12, 'hideg van', 'hideg lesz']],
    [27, null],
    [32, [12, 'meleg van', 'meleg lesz']],
    [36, [30, 'nagy a hőség', 'nagy lesz a hőség']],
    [Infinity, [60, 'extrém a hőség', 'extrém lesz a hőség']],
  ])));
  out.push(rainFactor(w, [10, 10, 25, 60]));
  if (any(w.codes, THUNDER)) out.push(f('thunder', [95, 'zivatar várható', 'zivatar várható']));
  if (any(w.codes, FREEZING)) out.push(f('ice', [80, 'ónos eső eshet', 'ónos eső eshet']));

  const soil = f('ground', SOIL[soilState(w)]);
  if (soil && w.snow >= 0.15) soil.pen = 80;
  out.push(soil);

  out.push(f('wind', below(w.gust ?? 0, [
    [50, null],
    [65, [15, 'erős a szél', 'erős lesz a szél']],
    [80, [50, 'viharos a szél', 'viharos lesz a szél']],
    [Infinity, [95, 'veszélyesen erős a szél', 'veszélyesen erős lesz a szél']],
  ])));
  out.push(f('vis', below(w.vis ?? 99999, [
    [200, [45, 'sűrű köd van', 'sűrű köd lehet']],
    [1000, [20, 'köd van', 'köd lehet']],
    [Infinity, null],
  ])));
  if (w.dark) out.push(f('light', [70, 'sötét van', 'sötét lesz']));
  else if (w.daylightLeft < 2) out.push(f('light', [25, 'hamar sötétedik', 'hamar sötétedik']));
  return out;
}

// HungaroMet event codes mapped to the factor they belong to.
const WARNINGS = {
  a: ['thunder', 'zivatarveszély van', 'zivatarveszély lesz'],
  b: ['wind', 'erős széllökések lehetnek', 'erős széllökések lehetnek'],
  c: ['rain', 'felhőszakadás jöhet', 'felhőszakadás jöhet'],
  d: ['road', 'ónos eső eshet', 'ónos eső eshet'],
  e: ['snow', 'hófúvás lehet', 'hófúvás lehet'],
  f: ['rain', 'kiadós eső várható', 'kiadós eső várható'],
  g: ['snow', 'havazás várható', 'havazás várható'],
  h: ['vis', 'tartós köd lehet', 'tartós köd lehet'],
  i: ['temp', 'extrém hideg van', 'extrém hideg lesz'],
  j: ['temp', 'tartós a hőség', 'tartós lesz a hőség'],
};

/** An active alert weighs more than a county-wide outlook for the whole day. */
function warningFactor(warning) {
  const known = WARNINGS[warning.event];
  if (!known) return null;
  const scale = warning.active ? [35, 65, 100] : [15, 45, 85];
  const pen = scale[Math.min(3, Math.max(1, warning.level)) - 1];
  return f(known[0], [pen, known[1], known[2]]);
}

function merge(factors) {
  const byKey = new Map();
  for (const x of factors) {
    if (x && (!byKey.has(x.key) || byKey.get(x.key).pen < x.pen)) byKey.set(x.key, x);
  }
  return [...byKey.values()].sort((a, b) => b.pen - a.pen);
}

export function levelOf(score) {
  if (score <= 13) return LEVEL.GO;
  if (score < 50) return LEVEL.YES_BUT;
  if (score < 80) return LEVEL.RATHER_NOT;
  return LEVEL.NO;
}

/** Only the facts, no advice: the bar on the page already says how good it is. */
function sentence(level, factors, mode, later) {
  const said = factors.filter((x) => x.pen >= 10 || (level === LEVEL.GO && x.pen > 0)).slice(0, 2);
  const text = said.map((x) => (later ? x.later : x.now)).join(' és ')
    || `${later ? 'jó lesz' : 'jó'} ${mode === 'road' ? 'a tapadás' : 'a talaj'}`;
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

const RATINGS = ['rossz', 'gyenge', 'közepes', 'jó'];

/**
 * @param w        window from describeWindow
 * @param mode     'road' | 'trail'
 * @param warnings [{event, level, text, active}] for the county
 */
export function assess(w, mode, { warnings = [], later = false } = {}) {
  const own = mode === 'road' ? roadFactors(w) : trailFactors(w);
  const factors = merge([...own, ...warnings.map(warningFactor)]);
  const [worst, ...rest] = factors.map((x) => x.pen);
  const score = (worst ?? 0) + rest.reduce((a, b) => a + b, 0) / 2;
  const level = levelOf(score);
  return {
    level,
    score,
    factors,
    text: sentence(level, factors, mode, later),
    bar: Math.min(10, Math.max(1, Math.floor((100 - score) / 10))), // 1 to 10
    rating: score < 5 ? 'tökéletes' : RATINGS[level],
  };
}
