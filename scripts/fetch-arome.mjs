// Turns the newest HungaroMet AROME forecast (2.5 km, 48 hours) into small map tiles.
// Usage: node scripts/fetch-arome.mjs <output folder>
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { get, listing, stamp, unzip } from './fetch-measurements.mjs';
import { parseNetcdf } from './netcdf.mjs';

const BASE = 'https://odp.met.hu/weather/nwp/AROME/nc';
const STEPS = 48;
const FIELDS = { temp: 'T2', ground: 'Tsurf', gust: 'Wgust', rain: 'PrecTot' };
// The model grid runs from its north-west corner, 0.025 degrees a step.
const GRID = { north: 49.5, west: 14.3, step: 0.025, rows: 185, cols: 401 };
// Hungary in tenths of a degree. One cell is about 11 x 8 km.
const AREA = { south: 457, north: 486, west: 161, east: 229 };

/** Mean of the model points around a cell centre given in tenths of a degree. */
export function cellMean(values, lat10, lon10) {
  const row = Math.round((GRID.north - lat10 / 10) / GRID.step);
  const col = Math.round((lon10 / 10 - GRID.west) / GRID.step);
  let sum = 0;
  let n = 0;
  for (let r = row - 1; r <= row + 1; r++) {
    for (let c = col - 1; c <= col + 1; c++) {
      const v = r < 0 || c < 0 || r >= GRID.rows || c >= GRID.cols ? -99999 : values[r * GRID.cols + c];
      if (v > -9999) { sum += v; n++; }
    }
  }
  return n ? sum / n : null;
}

const CONVERT = {
  temp: (k) => Math.round((k - 273.15) * 10) / 10,
  ground: (k) => Math.round((k - 273.15) * 10) / 10,
  gust: (ms) => Math.round(ms * 3.6),
};

/** The model counts rain from its start; the page needs the sum of each single hour. */
export const hourlyRain = (total) =>
  total.map((v, i) => (i === 0 || v == null || total[i - 1] == null ? null : Math.max(0, Math.round((v - total[i - 1]) * 10) / 10)));

const file = (field, run, step) => `AROME-${field}-${run}+${String(step).padStart(3, '0')}00.nc.zip`;

/** Newest run whose last files are all there. */
async function newestRun() {
  const runs = [];
  for (const hour of ['00', '06', '12', '18']) {
    const names = await listing(`${BASE}/${hour}/`, /^AROME-(T2|Tsurf|Wgust|PrecTot)-\d{8}_\d{4}\+04800\.nc\.zip$/);
    const count = new Map();
    for (const name of names) {
      const run = name.match(/\d{8}_\d{4}/)[0];
      count.set(run, (count.get(run) ?? 0) + 1);
    }
    for (const [run, n] of count) if (n === 4) runs.push(run);
  }
  return runs.sort().at(-1);
}

async function main(out) {
  const run = await newestRun();
  if (!run) throw new Error('no complete AROME run');
  const marker = join(out, 'run.json');
  const known = await readFile(marker, 'utf8').then(JSON.parse, () => null);
  if (known?.run === run) return console.log(`AROME ${run} is already here`);

  const cells = [];
  for (let lat = AREA.south; lat <= AREA.north; lat++) {
    for (let lon = AREA.west; lon <= AREA.east; lon++) {
      cells.push({ lat, lon, ...Object.fromEntries(Object.keys(FIELDS).map((k) => [k, Array(STEPS + 1).fill(null)])) });
    }
  }
  const jobs = Object.entries(FIELDS).flatMap(([key, field]) =>
    Array.from({ length: STEPS + 1 }, (_, step) => ({ key, step, url: `${BASE}/${run.slice(9, 11)}/${file(field, run, step)}`, field })));
  // Four downloads at a time, to be gentle with a public server.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const values = parseNetcdf(unzip(await get(job.url)))[job.field].read();
      for (const cell of cells) {
        const v = cellMean(values, cell.lat, cell.lon);
        cell[job.key][job.step] = v == null ? null : CONVERT[job.key]?.(v) ?? v;
      }
    }
  }));

  const start = stamp(run.replace('_', ''));
  const tiles = new Map();
  for (const { lat, lon, rain, ...rest } of cells) {
    const name = `${Math.floor(lat / 10)}_${Math.floor(lon / 10)}`;
    if (!tiles.has(name)) tiles.set(name, { start, cells: {} });
    tiles.get(name).cells[`${lat}_${lon}`] = { ...rest, rain: hourlyRain(rain) };
  }
  await mkdir(out, { recursive: true });
  for (const [name, tile] of tiles) await writeFile(join(out, `${name}.json`), JSON.stringify(tile));
  await writeFile(marker, JSON.stringify({ run, start }));
  console.log(`AROME ${run}: ${cells.length} cells in ${tiles.size} tiles`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv[2] ?? 'public/data/arome');
