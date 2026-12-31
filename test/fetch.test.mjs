import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combine, number, parseTable, parseWarnings, stamp } from '../scripts/fetch-measurements.mjs';

test('missing values become null, zero stays zero', () => {
  assert.equal(number('-999'), null);
  assert.equal(number(''), null);
  assert.equal(number('0.0'), 0);
});

test('timestamps are read as UTC', () => {
  assert.equal(stamp('202612310850'), Date.UTC(2026, 11, 31, 8, 50) / 1000);
  assert.equal(stamp('20261231'), Date.UTC(2026, 11, 31) / 1000);
});

test('padded tables parse into trimmed rows', () => {
  assert.deepEqual(parseTable('  Time;  r;EOR\n2026;  0.4;EOR\n'), [{ Time: '2026', r: '0.4', EOR: 'EOR' }]);
});

test('county outlooks and district alerts both map to counties, highest level wins', () => {
  const area = (code, event, level) => `<area><areadesc code="${code}">x</areadesc><info><event code="${event}">y</event><level code="${level}">1</level><description>Szél.</description></info></area>`;
  assert.deepEqual(parseWarnings(area(8, 'b', 1)), [{ county: 'Győr-Moson-Sopron', event: 'b', level: 1, text: 'Szél.' }]);
  const districts = parseWarnings(area(801, 'a', 1) + area(805, 'a', 2) + area(101, 'a', 1));
  assert.deepEqual(districts.map((w) => [w.county, w.level]), [['Győr-Moson-Sopron', 2], ['Budapest', 1]]);
});

test('stations combine metadata, hourly and daily rain, and live values', () => {
  const id = { StationNumber: '1' };
  const data = combine({
    meta: [{ ...id, StationName: 'Teszt', RegioName: 'Budapest XVIII.', Latitude: '47', Longitude: '19', Elevation: '100' }],
    tenMinutes: [{ ...id, Time: '202612310850', t: '8.6', fx: '10', v: '20000', r: '-999' }, { ...id, Time: '202612310840', t: '8.0', fx: '5', v: '-999', r: '0.2' }],
    hourly: [{ ...id, Time: '202612310800', r: '1.5' }, { ...id, Time: '202612310600', r: '0.5' }],
    daily: [{ ...id, Time: '20261229', rau: '3' }],
    alerts: {}, generated: 1,
  });
  const [s] = data.stations;
  assert.equal(s.county, 'Budapest');
  assert.deepEqual(s.hourly.slice(-3), [0.5, null, 1.5]);
  assert.deepEqual(s.daily, [3]);
  assert.deepEqual([s.temp, s.gust, s.vis, s.rain10], [8.6, 36, 20000, 0.2]);
});
