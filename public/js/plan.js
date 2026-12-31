// Combines windows and verdicts: how is it now, and would waiting help?
import { HOUR, describeWindow } from './series.js';
import { LEVEL, assess } from './verdict.js';

const LENGTH = 3;

function bestWindow(series, day, mode, warnings, notBefore) {
  let best = null;
  const noon = (day.sunrise + day.sunset) / 2;
  series.hours.forEach((h, i) => {
    if (h.t < day.sunrise || h.t < notBefore || h.t + LENGTH * HOUR > day.sunset + HOUR / 2) return;
    const w = describeWindow(series, i, { length: LENGTH });
    if (!w) return;
    const verdict = assess(w, mode, { warnings, later: true });
    const offNoon = Math.abs(h.t + (LENGTH * HOUR) / 2 - noon);
    if (!best || verdict.score < best.verdict.score || (verdict.score === best.verdict.score && offNoon < best.offNoon)) {
      best = { from: w.from, until: w.until, window: w, verdict, offNoon };
    }
  });
  return best;
}

export function warningsFor(met, county, when) {
  return (met?.warnings?.[when] ?? []).filter((w) => w.county === county);
}

export function makePlan(series, mode, { met = null, county = null, now }) {
  const start = series.hours.findLastIndex((h) => h.t <= now);
  const window = describeWindow(series, start, { length: LENGTH, live: series.live });
  if (!window) return null;

  const active = warningsFor(met, county, 'now').map((w) => ({ ...w, active: true }));
  const today = warningsFor(met, county, 'today');
  const tomorrow = warningsFor(met, county, 'tomorrow');
  const verdict = assess(window, mode, { warnings: [...active, ...today] });

  const upcoming = series.days.filter((d) => d.sunset > now);
  const isToday = upcoming[0] && upcoming[0].sunset - now < 24 * HOUR && sameDay(upcoming[0].sunrise, now);
  const rest = isToday ? upcoming.slice(1) : upcoming;

  const laterToday = isToday ? bestWindow(series, upcoming[0], mode, today, now + HOUR) : null;
  const days = rest.slice(0, 2).map((day, i) => bestWindow(series, day, mode, i === 0 ? tomorrow : [], now));

  return { window, verdict, warnings: [...active, ...today], laterToday, days, hint: hint(verdict, laterToday, days) };
}

export function sameDay(a, b) {
  const key = (t) => new Date(t * 1000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' });
  return key(a) === key(b);
}

export const clock = (t) =>
  Number(new Date(t * 1000).toLocaleString('en-GB', { timeZone: 'Europe/Budapest', hour: '2-digit', hour12: false }));

function hint(verdict, laterToday, days) {
  if (verdict.level === LEVEL.GO) return null;
  const options = [['ma', laterToday], ['holnap', days[0]], ['holnapután', days[1]]].filter(([, o]) => o);
  // Only worth waiting for if that ride is actually recommended.
  const better = options.find(([, o]) => o.verdict.level > verdict.level && o.verdict.level >= LEVEL.YES_BUT);
  if (better) return `Jobb lesz ${better[0]} ${clock(better[1].from)} és ${clock(better[1].until)} óra között.`;
  return verdict.level <= LEVEL.RATHER_NOT ? 'A következő két napban sem lesz jobb.' : null;
}
