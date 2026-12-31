import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePlan } from '../public/js/plan.js';
import { HOUR, applyMeasuredRain, buildSeries, correctTemperature, joinModels, nearbyStations, simulateRoad, simulateSoil } from '../public/js/series.js';

const place = { lat: 47.5, lon: 19, elevation: 120 };
const hours = (n, make = () => ({})) => Array.from({ length: n }, (_, i) => ({ t: i * HOUR, rain: 0, et0: 0.02, soil: 0.25, ...make(i) }));

test('stations far away or much higher do not speak for a place', () => {
  const met = { stations: [
    { name: 'near', lat: 47.55, lon: 19, el: 130 },
    { name: 'hill', lat: 47.51, lon: 19, el: 515 },
    { name: 'far', lat: 46.2, lon: 19, el: 100 },
  ] };
  assert.deepEqual(nearbyStations(met, place).map((s) => s.name), ['near']);
});

test('measured hourly rain replaces the model', () => {
  const rows = hours(48, () => ({ rain: 1 }));
  const met = { lastHour: 40 * HOUR, hourCount: 24, days: [] };
  applyMeasuredRain(rows, met, [{ km: 5, hourly: Array(24).fill(0), daily: [] }]);
  assert.equal(rows[40].rain, 0);
  assert.equal(rows[17].rain, 0);
  assert.equal(rows[16].rain, 1);
  assert.equal(rows[41].rain, 1, 'the forecast is left alone');
});

test('measured daily totals rescale the model and keep the sum', () => {
  const rows = hours(48, (i) => ({ rain: i === 10 ? 2 : i === 12 ? 6 : 0 }));
  const met = { lastHour: 47 * HOUR, hourCount: 1, days: [6 * HOUR] };
  applyMeasuredRain(rows, met, [{ km: 5, hourly: [null], daily: [4] }]);
  assert.equal(rows[10].rain, 1);
  assert.equal(rows[12].rain, 3);
});

test('a road dries in hours, soil stays muddy for days', () => {
  const rows = hours(24 * 5, (i) => ({ rain: i < 5 ? 6 : 0 }));
  simulateRoad(rows);
  simulateSoil(rows);
  assert.ok(rows[5].film > 0.1);
  assert.ok(rows[36].film < 0.1);
  assert.ok(rows[36].mud > 12);
  assert.ok(rows[119].mud < rows[36].mud);
});

function forecast({ rainAt = () => 0 } = {}) {
  const base = Date.UTC(2026, 5, 1, 0) / 1000 - 2 * HOUR; // midnight in Budapest
  const n = 24 * 10;
  const fill = (fn) => Array.from({ length: n }, (_, i) => fn(i));
  return { base, om: {
    elevation: 120,
    hourly: {
      time: fill((i) => base + i * HOUR),
      temperature_2m: fill(() => 21), precipitation: fill(rainAt), precipitation_probability: fill(() => 0),
      weather_code: fill(() => 1), wind_gusts_10m: fill(() => 15), visibility: fill(() => 30000),
      et0_fao_evapotranspiration: fill(() => 0.15), snow_depth: fill(() => 0), soil_moisture_3_to_9cm: fill(() => 0.22),
      soil_temperature_0cm: fill(() => 20), soil_temperature_6cm: fill(() => 18), sunshine_duration: fill(() => 3600),
    },
    daily: {
      sunrise: Array.from({ length: 10 }, (_, d) => base + (d * 24 + 5) * HOUR),
      sunset: Array.from({ length: 10 }, (_, d) => base + (d * 24 + 20) * HOUR),
    },
  } };
}

test('a plan covers now, later today and two more days', () => {
  const { base, om } = forecast();
  const now = base + (7 * 24 + 9.5) * HOUR;
  const plan = makePlan(buildSeries(om, null, place, now), 'road', { now });
  assert.equal(plan.verdict.level, 3);
  assert.ok(plan.laterToday);
  assert.equal(plan.days.length, 2);
  assert.ok(plan.days.every(Boolean));
  assert.equal(plan.hint, null);
});

test('it suggests tomorrow when today is washed out', () => {
  const { base, om } = forecast({ rainAt: (i) => (i >= 7 * 24 && i <= 7 * 24 + 23 ? 5 : 0) });
  const now = base + (7 * 24 + 9.5) * HOUR;
  const plan = makePlan(buildSeries(om, null, place, now), 'road', { now });
  assert.equal(plan.verdict.level, 0);
  assert.match(plan.hint, /^Jobb lesz holnap \d+ és \d+ óra között\.$/);
});

test('at night the next two days are still tomorrow and the day after', () => {
  const { base, om } = forecast();
  const now = base + (7 * 24 + 22) * HOUR;
  const plan = makePlan(buildSeries(om, null, place, now), 'trail', { now });
  assert.equal(plan.laterToday, null);
  assert.equal(plan.days.length, 2);
  assert.match(plan.verdict.text, /sötét/i);
});

test('before sunrise it counts as dark, with today still ahead', () => {
  const { base, om } = forecast();
  const now = base + (7 * 24 + 1) * HOUR;
  const plan = makePlan(buildSeries(om, null, place, now), 'road', { now });
  assert.equal(plan.window.dark, true);
  assert.ok(plan.laterToday);
});

test('it does not send you to a day that is bad as well', () => {
  const { base, om } = forecast({ rainAt: (i) => (i >= 7 * 24 ? 5 : 0) });
  const now = base + (7 * 24 + 9.5) * HOUR;
  const plan = makePlan(buildSeries(om, null, place, now), 'road', { now });
  assert.equal(plan.hint, 'A következő két napban sem lesz jobb.');
});

/** Six models that agree with the base forecast unless told otherwise. */
function modelsFor(om, change = () => ({})) {
  const { time } = om.hourly;
  return { time, list: Array.from({ length: 6 }, (_, k) => {
    const rows = time.map((_, i) => ({ temp: 21, rain: 0, gust: 15, vis: 30000, code: 1, ...change(k, i) }));
    return Object.fromEntries(['temp', 'rain', 'gust', 'vis', 'code'].map((key) => [key, rows.map((r) => r[key])]));
  }) };
}
const planWith = (change) => {
  const { base, om } = forecast();
  const now = base + (7 * 24 + 9.5) * HOUR;
  return makePlan(buildSeries(om, null, place, now, modelsFor(om, change)), 'road', { now });
};
const today = (i) => i >= 7 * 24;

test('one model alone cannot spoil the verdict', () => {
  const plan = planWith((k, i) => (k === 5 && today(i) ? { rain: 5, gust: 95, code: 95, temp: 2 } : {}));
  assert.equal(plan.verdict.level, 3);
  assert.equal(plan.window.gust, 15);
});

test('rain in most models counts, even if they disagree on the hour', () => {
  const plan = planWith((k, i) => (k < 4 && i === 7 * 24 + 10 + (k % 3) ? { rain: 2 } : {}));
  assert.equal(plan.window.rainPeak, 2);
  assert.match(plan.verdict.text, /esik/i);
});

test('rain in half of the models is only a chance', () => {
  const plan = planWith((k, i) => (k < 3 && today(i) ? { rain: 2 } : {}));
  assert.equal(plan.window.rain, 0);
  assert.equal(plan.window.prob, 25);
});

test('thunder counts from two models of six', () => {
  const plan = planWith((k, i) => (k < 2 && today(i) ? { code: 95 } : {}));
  assert.match(plan.verdict.text, /zivatar/i);
});

test('a model with missing values is skipped', () => {
  const plan = planWith((k) => (k === 0 ? { rain: null, vis: null, gust: null } : {}));
  assert.equal(plan.verdict.level, 3);
});

test('the Hungarian model outweighs two others, but not all of them', () => {
  const { base, om } = forecast();
  const now = base + (7 * 24 + 9.5) * HOUR;
  const flat = (v) => Array(49).fill(v);
  const local = { start: base + 7 * 24 * HOUR, temp: flat(15), ground: flat(9), gust: flat(45), rain: flat(0) };
  const gustOf = (n) => {
    const models = modelsFor(om, (k) => (k < n ? { gust: 45 } : {}));
    return buildSeries(om, null, place, now, joinModels(models, local)).hours.find((h) => h.t > now);
  };
  assert.equal(gustOf(0).gust, 15);
  assert.equal(gustOf(2).gust, 45);
  assert.equal(gustOf(0).ground, 9);
  const alone = buildSeries(om, null, place, now, joinModels(null, local)).hours.find((h) => h.t > now);
  assert.equal(alone.temp, 15);
});

test('station temperatures shift the next hours and fade out', () => {
  const rows = hours(24, () => ({ temp: 10 }));
  correctTemperature(rows, { observed: 10 * HOUR }, [{ km: 3, el: 120, temp: 13 }], 120);
  assert.equal(rows[9].temp, 10);
  assert.equal(rows[10].temp, 13);
  assert.ok(rows[13].temp > 11 && rows[13].temp < 13);
  assert.ok(rows[23].temp < 10.5);
});

test('sunshine is measured against the daylight in the window', () => {
  const { base, om } = forecast();
  om.hourly.sunshine_duration = om.hourly.sunshine_duration.map((_, i) => (i % 24 === 20 ? 3600 : 0));
  const at = (h) => { const now = base + (7 * 24 + h) * HOUR; return makePlan(buildSeries(om, null, place, now), 'road', { now }).window; };
  assert.deepEqual([at(19).sunHours, at(19).sunShare], [1, 1]);
  assert.deepEqual([at(9).sunHours, at(9).sunShare], [0, 0]);
  assert.equal(at(22).sunShare, null);
});
