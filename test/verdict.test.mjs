import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEVEL, assess } from '../public/js/verdict.js';

const day = { temp: 18, tempMin: 16, rain: 0, rainPeak: 0, prob: 0, codes: [1], gust: 14, vis: 30000, film: 0, mud: 4,
  snow: 0, ground: 20, ground6: 18, sunHours: 3, sunShare: 1, rain24: 0, rain72: 0, rain168: 0, dark: false, daylightLeft: 8 };
const both = (over, opts) => ['road', 'trail'].map((m) => assess({ ...day, ...over }, m, opts));

test('a perfect day is a go on both', () => {
  const [road, trail] = both({});
  assert.equal(road.level, LEVEL.GO);
  assert.equal(road.text, 'Jó a tapadás.');
  assert.equal(trail.text, 'Jó a talaj.');
});

test('deep mud after rainy days: fine on asphalt, a "but" off-road', () => {
  const [road, trail] = both({ mud: 30, rain72: 45 });
  assert.equal(road.level, LEVEL.GO);
  assert.equal(trail.level, LEVEL.YES_BUT);
  assert.equal(trail.text, 'Mély a sár.');
});

test('steady rain hurts the road more than the trail', () => {
  const [road, trail] = both({ rain: 3, rainPeak: 1.2, film: 0.8 });
  assert.ok(road.score > trail.score);
  assert.equal(road.level, LEVEL.RATHER_NOT);
  assert.ok(!road.factors.some((x) => x.key === 'road'), 'rain already implies a wet road');
});

test('ice on the road is a no, whatever else is fine', () => {
  const [road] = both({ temp: 2, tempMin: 0, ground: -1, film: 0.3 });
  assert.equal(road.level, LEVEL.NO);
  assert.match(road.text, /jeges/i);
});

test('cold but dry asphalt is not called icy', () => {
  const [road] = both({ temp: 8, tempMin: 0, ground: -1, film: 0 });
  assert.equal(road.level, LEVEL.YES_BUT);
  assert.equal(road.text, 'Hideg van.');
});

test('thunderstorm and storm gusts are a no on both', () => {
  for (const v of both({ codes: [95] })) assert.equal(v.level, LEVEL.NO);
  for (const v of both({ gust: 90 })) assert.equal(v.level, LEVEL.NO);
});

test('darkness is a minus on road, a big one off-road', () => {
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
  const outlook = assess({ ...day, gust: 42 }, 'road', { warnings: [w] });
  const active = assess({ ...day, gust: 42 }, 'road', { warnings: [{ ...w, active: true }] });
  assert.ok(active.score > outlook.score);
  assert.equal(outlook.factors.filter((x) => x.key === 'wind').length, 1);
  assert.equal(assess(day, 'road', { warnings: [{ event: 'x', level: 3 }] }).level, LEVEL.GO);
});

test('the bar shrinks as conditions get worse', () => {
  const at = (over) => assess({ ...day, ...over }, 'road');
  assert.deepEqual([at({}).bar, at({}).rating], [10, 'tökéletes']);
  const bars = [{}, { temp: 12 }, { temp: 9 }, { rainPeak: 1 }, { gust: 90 }].map((o) => at(o).bar);
  assert.deepEqual(bars, [...bars].sort((a, b) => b - a));
  assert.equal(new Set(bars).size, 5);
});

test('ten is only for 15 to 20 degrees, light wind and sun', () => {
  for (const temp of [15, 18, 20]) for (const v of both({ temp })) assert.equal(v.bar, 10);
  for (const over of [{ temp: 12 }, { temp: 24 }, { gust: 28 }, { sunShare: 0.2 }]) for (const v of both(over)) assert.ok(v.bar < 10, JSON.stringify(over));
  for (const v of both({ temp: 9, gust: 27, sunShare: 0 })) assert.ok(v.bar <= 6, String(v.bar));
});

test('every card is graded by its own value', () => {
  const grades = (over, mode = 'road') => assess({ ...day, ...over }, mode).grades;
  assert.ok(Object.values(grades({})).every((g) => g === LEVEL.GO));
  const windy = grades({ gust: 38 });
  assert.equal(windy.wind, LEVEL.RATHER_NOT);
  assert.equal(windy.temp, LEVEL.GO);
  assert.equal(grades({ sunShare: 0 }).sun, LEVEL.YES_BUT);
  assert.equal(grades({ sunShare: null }).sun, null);
  assert.equal(grades({ rainPeak: 1, rain: 2, film: 0.5 }).road, LEVEL.NO, 'wet while it rains');
  assert.equal(grades({ rain72: 60 }).rain72, LEVEL.GO);
  assert.equal(grades({ rain72: 60 }, 'trail').rain72, LEVEL.NO);
});

test('asphalt is judged strictly', () => {
  const level = (over) => assess({ ...day, ...over }, 'road').level;
  assert.equal(level({ gust: 25 }), LEVEL.GO);
  for (const over of [{ temp: 12 }, { temp: 14, ground: 7 }, { gust: 38 }, { film: 0.06 }, { prob: 40 }]) {
    assert.equal(level(over), LEVEL.YES_BUT, JSON.stringify(over));
  }
  for (const over of [{ temp: 4 }, { film: 0.3 }, { rainPeak: 0.2 }, { rainPeak: 1 }, { gust: 48 }, { vis: 800 }]) assert.equal(level(over), LEVEL.RATHER_NOT, JSON.stringify(over));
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
                assert.ok(v.bar >= 1 && v.bar <= 10 && v.rating);
              }
});
