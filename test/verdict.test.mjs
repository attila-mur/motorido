import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVEL, assess } from '../public/js/verdict.js';

const day = { temp: 21, tempMin: 19, rain: 0, rainPeak: 0, prob: 0, codes: [1], gust: 20, vis: 30000, film: 0, mud: 4,
  snow: 0, ground: 20, ground6: 18, sun: 600, rain24: 0, rain72: 0, rain168: 0, dark: false, daylightLeft: 8 };
const both = (over, opts) => ['road', 'trail'].map((m) => assess({ ...day, ...over }, m, opts));

test('a perfect day is a go on both', () => {
  const [road, trail] = both({});
  assert.equal(road.level, LEVEL.GO);
  assert.equal(road.text, 'Irány az út, ideális motoros idő van.');
  assert.equal(trail.text, 'Irány a terep, jó a talaj.');
});

test('deep mud after rainy days: fine on asphalt, a "but" off-road', () => {
  const [road, trail] = both({ mud: 30, rain72: 45 });
  assert.equal(road.level, LEVEL.GO);
  assert.equal(trail.level, LEVEL.YES_BUT);
  assert.equal(trail.text, 'Jó terepezni, de mély sárra számíts.');
});

test('steady rain hurts the road more than the trail', () => {
  const [road, trail] = both({ rain: 3, rainPeak: 1.2, film: 0.8 });
  assert.ok(road.score > trail.score);
  assert.equal(road.level, LEVEL.YES_BUT);
  assert.ok(!road.factors.some((x) => x.key === 'road'), 'rain already implies a wet road');
});

test('ice on the road is a no, whatever else is fine', () => {
  const [road] = both({ temp: 2, tempMin: 0, ground: -1, film: 0.3 });
  assert.equal(road.level, LEVEL.NO);
  assert.match(road.text, /jeges/);
});

test('cold but dry asphalt is not called icy', () => {
  const [road] = both({ temp: 5, tempMin: 0, ground: -1, film: 0 });
  assert.equal(road.level, LEVEL.YES_BUT);
  assert.equal(road.text, 'Mehetsz, de hideg van.');
});

test('thunderstorm and storm gusts are a no on both', () => {
  for (const v of both({ codes: [95] })) assert.equal(v.level, LEVEL.NO);
  for (const v of both({ gust: 90 })) assert.equal(v.level, LEVEL.NO);
});

test('darkness is a small minus on road, a big one off-road', () => {
  const [road, trail] = both({ dark: true, daylightLeft: 0 });
  assert.equal(road.level, LEVEL.YES_BUT);
  assert.equal(trail.level, LEVEL.RATHER_NOT);
});

test('dense fog is worse on the road', () => {
  const [road, trail] = both({ vis: 150 });
  assert.equal(road.level, LEVEL.NO);
  assert.equal(trail.level, LEVEL.YES_BUT);
});

test('official warnings count, active ones more, and never twice', () => {
  const w = { event: 'b', level: 2, text: 'Viharos szél.' };
  const outlook = assess({ ...day, gust: 50 }, 'road', { warnings: [w] });
  const active = assess({ ...day, gust: 50 }, 'road', { warnings: [{ ...w, active: true }] });
  assert.ok(active.score > outlook.score);
  assert.equal(outlook.factors.filter((x) => x.key === 'wind').length, 1);
  assert.equal(assess(day, 'road', { warnings: [{ event: 'x', level: 3 }] }).level, LEVEL.GO);
});

test('every combination gives one clean sentence', () => {
  for (const temp of [-12, -5, 1, 6, 10, 20, 31, 34, 37, 41])
    for (const mud of [0, 4, 8, 15, 30])
      for (const rainPeak of [0, 0.2, 1, 6])
        for (const gust of [10, 40, 55, 70, 95])
          for (const dark of [true, false])
            for (const later of [true, false])
              for (const v of both({ temp, tempMin: temp, ground: temp, ground6: temp, mud, rainPeak, rain: rainPeak * 2, gust, dark }, { later })) {
                assert.match(v.text, /^[A-ZÁÉÍÓÖŐÚÜŰ][^.]+\.$/, v.text);
                assert.doesNotMatch(v.text, /undefined|null|NaN|: \.|de \./, v.text);
                assert.doesNotMatch(v.tip ?? '', /esőruh/);
              }
});
