// The heart of the app: turns a described time window into a sentence.
// Every factor gets a penalty. The worst one counts in full, the rest by half.

export const LEVEL = { NO: 0, RATHER_NOT: 1, YES_BUT: 2, GO: 3 };

const any = (codes, list) => codes.some((c) => list.includes(c));
const THUNDER = [95, 96, 99];
const FREEZING = [56, 57, 66, 67];
const SNOW = [71, 73, 75, 77, 85, 86];

/** Picks the first [limit, result] pair whose limit is above the value. */
const below = (value, steps) => steps.find(([limit]) => value < limit)?.[1] ?? null;

/** Penalty between the given [value, penalty] points, on straight lines. */
function curve(value, points) {
  const i = points.findIndex(([x]) => value <= x);
  if (i === 0) return points[0][1];
  if (i < 0) return points.at(-1)[1];
  const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
  return y0 + ((value - x0) / (x1 - x0)) * (y1 - y0);
}

/** A penalty that grows smoothly, with the words for where the value falls. */
const graded = (key, value, points, words) => {
  const pen = curve(value, points);
  return pen > 0 ? f(key, [pen, ...below(value, words)]) : null;
};

// Full marks only for 15 to 20 degrees, light wind and sunshine.
function sunFactor(w) {
  if (w.sunShare == null || w.dark) return null;
  return graded('sun', w.sunShare, [[0, 16], [0.8, 0]], [[0.25, ['borús az idő', 'borús lesz az idő']], [Infinity, ['kevés a napsütés', 'kevés lesz a napsütés']]]);
}

/** [penalty, said about now, said about later] */
const f = (key, parts) => parts && { key, pen: parts[0], now: parts[1], later: parts[2] };

function rainFactor(w, pens) {
  const [chance, drizzle, steady, heavy] = pens;
  if (w.rainPeak >= 4 || w.rain >= 8) return f('rain', [heavy, 'szakad az eső', 'szakadni fog az eső']);
  if (w.rainPeak >= 0.5) return f('rain', [steady, 'esik', 'esni fog']);
  if (w.rainPeak >= 0.1) return f('rain', [drizzle, 'szemerkélhet az eső', 'szemerkélhet az eső']);
  if (w.prob >= 50) return f('rain', [chance, 'eleredhet az eső', 'eleredhet az eső']);
  if (w.prob >= 30 && chance > 10) return f('rain', [chance * 0.75, 'kis eséllyel eleredhet az eső', 'kis eséllyel eleredhet az eső']);
  return null;
}

function isIcy(w) {
  const ground = w.ground ?? w.tempMin;
  return any(w.codes, FREEZING) || (w.film > 0.05 && w.tempMin <= 1.5 && ground <= 0.5);
}

// Strict on purpose: the riders are fast, so grip, wind and sight have to be better than for touring.
function roadFactors(w) {
  const out = [];
  out.push(graded('temp', w.temp, [[0, 100], [5, 60], [10, 35], [13, 16], [15, 0], [20, 0], [25, 10], [30, 24], [35, 45], [38, 65]], [
    [0, ['fagy van', 'fagy lesz']],
    [5, ['nagyon hideg van', 'nagyon hideg lesz']],
    [10, ['hideg van', 'hideg lesz']],
    [18, ['hűvös van', 'hűvös lesz']],
    [32, ['meleg van', 'meleg lesz']],
    [37, ['nagy a hőség', 'nagy lesz a hőség']],
    [Infinity, ['extrém a hőség', 'extrém lesz a hőség']],
  ]));
  out.push(sunFactor(w));

  const rain = rainFactor(w, [30, 55, 70, 100]);
  out.push(rain);
  if (any(w.codes, THUNDER)) out.push(f('thunder', [90, 'zivatar várható', 'zivatar várható']));
  if (any(w.codes, SNOW) || w.snow >= 0.01) out.push(f('snow', [100, 'havas az út', 'havas lehet az út']));
  if (isIcy(w)) out.push(f('road', [100, 'jeges lehet az út', 'jeges lehet az út']));
  else if (w.film > 0.1 && !(rain && rain.pen >= 45)) out.push(f('road', [55, 'vizes az út', 'vizes lehet az út']));
  else if (w.film > 0.04 && !(rain && rain.pen >= 45)) out.push(f('road', [25, 'nyirkos az út', 'nyirkos lehet az út']));
  else if (w.temp >= 13 && w.ground != null && w.ground < 10) out.push(f('road', [20, 'hideg az aszfalt', 'hideg lesz az aszfalt']));

  out.push(graded('wind', w.gust ?? 0, [[15, 0], [30, 14], [40, 35], [50, 65], [65, 100]], [
    [30, ['szellős az idő', 'szellős lesz az idő']],
    [40, ['fúj a szél', 'fújni fog a szél']],
    [50, ['erős a szél', 'erős lesz a szél']],
    [65, ['viharos a szél', 'viharos lesz a szél']],
    [Infinity, ['veszélyesen erős a szél', 'veszélyesen erős lesz a szél']],
  ]));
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
  out.push(graded('temp', w.temp, [[-8, 75], [0, 48], [5, 32], [10, 18], [15, 0], [20, 0], [25, 14], [30, 32], [36, 60]], [
    [-8, ['kemény fagy van', 'kemény fagy lesz']],
    [0, ['fagy van', 'fagy lesz']],
    [8, ['hideg van', 'hideg lesz']],
    [18, ['hűvös van', 'hűvös lesz']],
    [30, ['meleg van', 'meleg lesz']],
    [36, ['nagy a hőség', 'nagy lesz a hőség']],
    [Infinity, ['extrém a hőség', 'extrém lesz a hőség']],
  ]));
  out.push(sunFactor(w));
  out.push(rainFactor(w, [10, 10, 25, 60]));
  if (any(w.codes, THUNDER)) out.push(f('thunder', [95, 'zivatar várható', 'zivatar várható']));
  if (any(w.codes, FREEZING)) out.push(f('ice', [80, 'ónos eső eshet', 'ónos eső eshet']));

  const soil = f('ground', SOIL[soilState(w)]);
  if (soil && w.snow >= 0.15) soil.pen = 80;
  out.push(soil);

  out.push(graded('wind', w.gust ?? 0, [[15, 0], [30, 10], [50, 28], [65, 55], [80, 95]], [
    [30, ['szellős az idő', 'szellős lesz az idő']],
    [50, ['fúj a szél', 'fújni fog a szél']],
    [65, ['erős a szél', 'erős lesz a szél']],
    [80, ['viharos a szél', 'viharos lesz a szél']],
    [Infinity, ['veszélyesen erős a szél', 'veszélyesen erős lesz a szél']],
  ]));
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

/** 1 to 10. Ten is kept for days with practically nothing to complain about. */
const barOf = (score) => (score < 5 ? 10 : Math.min(9, Math.max(1, Math.floor((100 - score) / 10))));

/** The level (colour and word) follows the bar, so the two never disagree. */
const levelOf = (bar) => (bar >= 8 ? LEVEL.GO : bar >= 5 ? LEVEL.YES_BUT : bar >= 3 ? LEVEL.RATHER_NOT : LEVEL.NO);

/** Only the facts, no advice: the bar on the page already says how good it is. */
function sentence(factors, mode, later) {
  const said = factors.filter((x) => x.pen >= 5).slice(0, 2);
  const text = said.map((x) => (later ? x.later : x.now)).join(' és ')
    || `${later ? 'jó lesz' : 'jó'} ${mode === 'road' ? 'a tapadás' : 'a talaj'}`;
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

export const RATINGS = ['rossz', 'gyenge', 'közepes', 'jó'];

/** One value on its own is judged harder than the whole: a small flaw already shows. */
const gradeOf = (pen) => (pen < 5 ? LEVEL.GO : pen < 25 ? LEVEL.YES_BUT : pen < 50 ? LEVEL.RATHER_NOT : LEVEL.NO);

/** How good each shown value is, as a level. Null means there is nothing to judge. */
function gradeFacts(w, mode, factors) {
  const pen = (...keys) => Math.max(0, ...factors.filter((x) => keys.includes(x.key)).map((x) => x.pen));
  const rain = pen('rain', 'thunder', 'ice');
  // When it rains the wet road is not a factor of its own, but it is still wet.
  const road = Math.max(pen('road', 'snow'), w.film > 0.1 ? 55 : 0);
  return {
    temp: gradeOf(pen('temp')),
    rain: gradeOf(rain),
    road: gradeOf(road),
    ground: gradeOf(pen('ground', 'snow')),
    // Rain of the past days only matters where it turns into mud.
    rain72: gradeOf(mode === 'road' ? 0 : curve(w.rain72, [[5, 0], [15, 15], [30, 35], [50, 60]])),
    wind: gradeOf(pen('wind')),
    vis: w.vis == null ? null : gradeOf(pen('vis')),
    sun: w.sunShare == null ? null : gradeOf(pen('sun')),
    light: gradeOf(pen('light')),
  };
}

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
  const bar = barOf(score);
  const level = levelOf(bar);
  return {
    level,
    score,
    factors,
    grades: gradeFacts(w, mode, factors),
    text: sentence(factors, mode, later),
    bar,
    rating: bar === 10 ? 'tökéletes' : RATINGS[level],
  };
}
