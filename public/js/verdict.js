// The heart of the app: turns a described time window into a sentence.
// Every factor gets a penalty. The worst one counts in full, the rest by half.

export const LEVEL = { NO: 0, RATHER_NOT: 1, YES_BUT: 2, GO: 3 };

const any = (codes, list) => codes.some((c) => list.includes(c));
const THUNDER = [95, 96, 99];
const FREEZING = [56, 57, 66, 67];
const SNOW = [71, 73, 75, 77, 85, 86];

/** Picks the first [limit, result] pair whose limit is above the value. */
const below = (value, steps) => steps.find(([limit]) => value < limit)?.[1] ?? null;

/** [penalty, said about now, said about later, advice] */
const f = (key, parts) => parts && { key, pen: parts[0], now: parts[1], later: parts[2], tip: parts[3] };

const COLD = 'Öltözz rétegesen, a menetszéltől jóval hidegebbnek érzed majd.';
const HEAT = 'Vigyél vizet, és tarts több pihenőt.';
const GRIP = 'Hagyj nagyobb követési távolságot, és óvatosan a felfestéseken.';
const FOG = 'Láthatósági mellény, tompított fény, kisebb tempó.';
const GUST = 'Hídon és erdősáv után oldalról kaphat el a szél.';

function rainFactor(w, pens) {
  const [drizzle, steady, heavy] = pens;
  const coat = 'Vigyél esőruhát.';
  if (w.rainPeak >= 4 || w.rain >= 8) return f('rain', [heavy, 'szakad az eső', 'szakadni fog az eső', coat]);
  if (w.rainPeak >= 0.5) return f('rain', [steady, 'esős az idő', 'esni fog', coat]);
  if (w.rainPeak >= 0.1) return f('rain', [drizzle, 'szemerkélhet az eső', 'szemerkélhet az eső', coat]);
  if (w.prob >= 50) return f('rain', [10, 'eleredhet az eső', 'eleredhet az eső', coat]);
  return null;
}

function isIcy(w) {
  const ground = w.ground ?? w.tempMin;
  return any(w.codes, FREEZING) || (w.film > 0.05 && w.tempMin <= 1.5 && ground <= 0.5);
}

function roadFactors(w) {
  const out = [];
  out.push(f('temp', below(w.temp, [
    [-3, [90, 'fagy van', 'fagy lesz', COLD]],
    [3, [55, 'nagyon hideg van', 'nagyon hideg lesz', COLD]],
    [8, [30, 'hideg van', 'hideg lesz', COLD]],
    [12, [12, 'hűvös van', 'hűvös lesz', COLD]],
    [30, null],
    [35, [12, 'meleg van', 'meleg lesz', HEAT]],
    [38, [30, 'nagy a hőség', 'nagy lesz a hőség', HEAT]],
    [Infinity, [55, 'extrém a hőség', 'extrém lesz a hőség', HEAT]],
  ])));

  const rain = rainFactor(w, [25, 45, 85]);
  out.push(rain);
  if (any(w.codes, THUNDER)) out.push(f('thunder', [90, 'zivatar várható', 'zivatar várható', 'Zivatarban állj meg fedett helyen, ne fa alatt.']));
  if (any(w.codes, SNOW) || w.snow >= 0.01) out.push(f('snow', [100, 'havas az út', 'havas lehet az út', 'Várd meg, amíg letakarítják és felszárad.']));
  if (isIcy(w)) out.push(f('road', [100, 'jeges lehet az út', 'jeges lehet az út', 'Hídon és árnyékban fagy le leghamarabb.']));
  else if (w.film > 0.1 && !(rain && rain.pen > 10)) out.push(f('road', [18, 'vizes az út', 'vizes lehet az út', GRIP]));

  out.push(f('wind', below(w.gust ?? 0, [
    [35, null],
    [45, [12, 'szeles az idő', 'szeles lesz az idő', GUST]],
    [60, [30, 'erős a szél', 'erős lesz a szél', GUST]],
    [80, [60, 'viharos a szél', 'viharos lesz a szél', GUST]],
    [Infinity, [100, 'veszélyesen erős a szél', 'veszélyesen erős lesz a szél', GUST]],
  ])));
  out.push(f('vis', below(w.vis ?? 99999, [
    [200, [90, 'sűrű köd van', 'sűrű köd lehet', FOG]],
    [1000, [45, 'köd van', 'köd lehet', FOG]],
    [3000, [12, 'párás a levegő', 'párás lesz a levegő', FOG]],
    [Infinity, null],
  ])));
  if (w.dark) out.push(f('light', [20, 'sötét van', 'sötét lesz', 'Sötétben a vadak is mozognak, lassíts erdős szakaszon.']));
  else if (w.daylightLeft < 1.5) out.push(f('light', [12, 'hamar sötétedik', 'hamar sötétedik', 'Tervezd úgy, hogy világosban hazaérj.']));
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

const MUD_TIP = 'Engedj a gumikból, és kerüld a felázott erdei utakat, mert tönkreteszed őket.';
const SOIL = {
  snow: [35, 'havas a talaj', 'havas lesz a talaj', 'A hó alatt nem látod a jeget és a gödröket.'],
  frozen: [25, 'fagyott a talaj', 'fagyott lesz a talaj', 'A megfagyott keréknyom könnyen kirántja a kormányt.'],
  deep: [38, 'mély a sár', 'mély lesz a sár', MUD_TIP],
  muddy: [25, 'sáros a talaj', 'sáros lesz a talaj', MUD_TIP],
  damp: [11, 'helyenként sáros a talaj', 'helyenként sáros lesz a talaj', 'Az árnyékos, mélyebb részeken maradhatott sár.'],
  dusty: [6, 'porzik a talaj', 'porzani fog a talaj', 'Tarts nagyobb távolságot, hogy láss a portól.'],
  ideal: null,
};

function trailFactors(w) {
  const out = [];
  out.push(f('temp', below(w.temp, [
    [-8, [60, 'kemény fagy van', 'kemény fagy lesz', COLD]],
    [0, [28, 'fagy van', 'fagy lesz', COLD]],
    [5, [12, 'hideg van', 'hideg lesz', COLD]],
    [27, null],
    [32, [12, 'meleg van', 'meleg lesz', HEAT]],
    [36, [30, 'nagy a hőség', 'nagy lesz a hőség', HEAT]],
    [Infinity, [60, 'extrém a hőség', 'extrém lesz a hőség', HEAT]],
  ])));
  out.push(rainFactor(w, [10, 25, 60]));
  if (any(w.codes, THUNDER)) out.push(f('thunder', [95, 'zivatar várható', 'zivatar várható', 'Nyílt terepen a villám a legnagyobb veszély.']));
  if (any(w.codes, FREEZING)) out.push(f('ice', [80, 'ónos eső eshet', 'ónos eső eshet', 'Ilyenkor odáig is veszélyes eljutni.']));

  const soil = f('ground', SOIL[soilState(w)]);
  if (soil && w.snow >= 0.15) soil.pen = 80;
  out.push(soil);

  out.push(f('wind', below(w.gust ?? 0, [
    [50, null],
    [65, [15, 'erős a szél', 'erős lesz a szél', 'Erdőben figyelj a lehulló ágakra.']],
    [80, [50, 'viharos a szél', 'viharos lesz a szél', 'Erdőben figyelj a lehulló ágakra.']],
    [Infinity, [95, 'veszélyesen erős a szél', 'veszélyesen erős lesz a szél', 'Kerüld az erdőt, fák dőlhetnek ki.']],
  ])));
  out.push(f('vis', below(w.vis ?? 99999, [
    [200, [45, 'sűrű köd van', 'sűrű köd lehet', FOG]],
    [1000, [20, 'köd van', 'köd lehet', FOG]],
    [Infinity, null],
  ])));
  if (w.dark) out.push(f('light', [70, 'sötét van', 'sötét lesz', 'Terepre világosban indulj.']));
  else if (w.daylightLeft < 2) out.push(f('light', [25, 'hamar sötétedik', 'hamar sötétedik', 'Tervezd úgy, hogy világosban kiérj a terepről.']));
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
  return f(known[0], [pen, known[1], known[2], warning.text || 'Nézd meg a HungaroMet figyelmeztetését.']);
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

function sentence(level, factors, w, mode, later) {
  const road = mode === 'road';
  const said = factors.filter((x) => x.pen >= 10 || (level === LEVEL.GO && x.pen > 0)).slice(0, 2);
  const list = said.map((x) => (later ? x.later : x.now)).join(' és ');

  if (level === LEVEL.GO) {
    const start = road ? 'Irány az út' : 'Irány a terep';
    if (list) return `${start}, csak ${said[0][later ? 'later' : 'now']}.`;
    if (!road) return `${start}, ${later ? 'jó lesz' : 'jó'} a talaj.`;
    const great = w.sun > 250 && w.temp >= 17 && w.temp <= 28;
    return `${start}, ${great ? 'ideális' : 'jó'} motoros idő ${later ? 'lesz' : 'van'}.`;
  }
  if (level === LEVEL.YES_BUT) {
    const start = road ? 'Mehetsz' : later ? 'Jó lesz terepezni' : 'Jó terepezni';
    const deep = said.length === 1 && said[0].key === 'ground' && soilState(w) === 'deep';
    return `${start}, de ${deep ? 'mély sárra számíts' : list}.`;
  }
  if (level === LEVEL.RATHER_NOT) return `Inkább hagyd ki: ${list}.`;
  return `${road ? 'Ne ülj motorra' : 'Ne menj terepre'}: ${list}.`;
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
  const level = levelOf(score);
  return {
    level,
    score,
    factors,
    text: sentence(level, factors, w, mode, later),
    tip: factors[0]?.pen >= 10 ? factors[0].tip : null,
  };
}
