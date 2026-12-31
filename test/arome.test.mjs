import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellMean, hourlyRain } from '../scripts/fetch-arome.mjs';
import { parseNetcdf } from '../scripts/netcdf.mjs';

test('reads a classic NetCDF file', () => {
  const int = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((v, i) => b.writeInt32BE(v, i * 4)); return b; };
  const head = [Buffer.from('CDF\x01', 'latin1'), int(0, 10, 1, 1), Buffer.from('x\0\0\0'), int(2, 0, 0, 11, 1, 2), Buffer.from('T2\0\0'), int(1, 0, 0, 0, 5, 8)];
  const begin = Buffer.concat(head).length + 4;
  const data = Buffer.alloc(8);
  data.writeFloatBE(1.5, 0);
  data.writeFloatBE(-2, 4);
  assert.deepEqual(parseNetcdf(Buffer.concat([...head, int(begin), data])).T2.read(), [1.5, -2]);
  assert.throws(() => parseNetcdf(Buffer.from('HDF5 something')));
});

test('running rain totals become hourly sums', () => {
  assert.deepEqual(hourlyRain([0, 0.5, 0.5, 2, null, 3]), [null, 0.5, 0, 1.5, null, null]);
});

test('a cell averages the points around its centre and skips gaps', () => {
  const grid = Array(185 * 401).fill(-99999);
  const at = (lat, lon) => Math.round((49.5 - lat) / 0.025) * 401 + Math.round((lon - 14.3) / 0.025);
  grid[at(47.5, 19)] = 4;
  grid[at(47.525, 19)] = 6;
  grid[at(47.6, 19)] = 100;
  assert.equal(cellMean(grid, 475, 190), 5);
  assert.equal(cellMean(grid, 460, 170), null);
});
