// Collects HungaroMet station measurements and warnings into one small JSON.
// Usage: node scripts/fetch-measurements.mjs <output.json>
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const BASE = 'https://odp.met.hu/weather';
const SYNOP = `${BASE}/weather_reports/synoptic/hungary`;
const HOURS = 24;

export async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (i >= tries) throw error;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

/** Reads the first file of a zip archive. */
export function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0) throw new Error('not a zip file');
  const dir = buf.readUInt32LE(end + 16);
  const method = buf.readUInt16LE(dir + 10);
  const size = buf.readUInt32LE(dir + 20);
  const local = buf.readUInt32LE(dir + 42);
  const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(from, from + size);
  return method === 0 ? data : inflateRawSync(data);
}

/** Semicolon separated, space padded, -999 means missing. */
export function parseTable(text) {
  const [head, ...lines] = text.split(/\r?\n/).filter((l) => l.includes(';'));
  const names = head.split(';').map((n) => n.trim());
  return lines.map((line) => {
    const cells = line.split(';');
    return Object.fromEntries(names.map((n, i) => [n, (cells[i] ?? '').trim()]));
  });
}

export const number = (v) => (v === undefined || v === '' || Number(v) <= -999 || Number.isNaN(Number(v)) ? null : Number(v));

/** 202612310850 or 20261231 (UTC) to unix seconds. */
export const stamp = (s) =>
  Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +(s.slice(8, 10) || 0), +(s.slice(10, 12) || 0)) / 1000;

export function parseWarnings(xml) {
  const tag = (s, name) => s.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1].trim() ?? '';
  const code = (s, name) => s.match(new RegExp(`<${name} code="([^"]*)"`))?.[1] ?? '';
  const out = new Map();
  for (const [, area] of xml.matchAll(/<area>([\s\S]*?)<\/area>/g)) {
    // Active alerts come per district: 805 is a district of county 8.
    const id = Number(code(area, 'areadesc'));
    const county = COUNTIES[id > 100 ? Math.floor(id / 100) : id];
    if (!county) continue;
    for (const [, info] of area.matchAll(/<info>([\s\S]*?)<\/info>/g)) {
      const w = { county, event: code(info, 'event'), level: Number(code(info, 'level')), text: tag(info, 'description') };
      const key = `${county}/${w.event}`;
      if (w.level > 0 && !(out.get(key)?.level >= w.level)) out.set(key, w);
    }
  }
  return [...out.values()];
}

const COUNTIES = ['', 'Budapest', 'Baranya', 'Bács-Kiskun', 'Békés', 'Borsod-Abaúj-Zemplén', 'Csongrád-Csanád', 'Fejér',
  'Győr-Moson-Sopron', 'Hajdú-Bihar', 'Heves', 'Komárom-Esztergom', 'Nógrád', 'Pest', 'Somogy', 'Szabolcs-Szatmár-Bereg',
  'Jász-Nagykun-Szolnok', 'Tolna', 'Vas', 'Veszprém', 'Zala'];

export async function listing(url, pattern) {
  const html = (await get(url)).toString('latin1');
  return [...new Set([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((n) => pattern.test(n)))].sort();
}

/** Four downloads at a time, to be gentle with a public server. */
async function tables(urls) {
  const out = [];
  for (let i = 0; i < urls.length; i += 4) {
    const part = await Promise.allSettled(urls.slice(i, i + 4).map(async (u) => parseTable(unzip(await get(u)).toString('utf8'))));
    part.forEach((p, j) => (p.status === 'fulfilled' ? out.push(p.value) : console.warn('skipped', urls[i + j], p.reason.message)));
  }
  return out;
}

async function warnings(kind) {
  const names = await listing(`${BASE}/warnings/${kind}/`, /\.xml\.zip$/);
  return names.length ? parseWarnings(unzip(await get(`${BASE}/warnings/${kind}/${names.at(-1)}`)).toString('utf8')) : [];
}

export function combine({ meta, tenMinutes, hourly, daily, alerts, generated }) {
  const stations = new Map();
  for (const m of meta) {
    stations.set(m.StationNumber, {
      name: m.StationName,
      county: m.RegioName.replace(/^Budapest.*/, 'Budapest'),
      lat: number(m.Latitude),
      lon: number(m.Longitude),
      el: number(m.Elevation),
    });
  }

  const observed = Math.max(...tenMinutes.map((r) => stamp(r.Time)));
  const lastHour = Math.max(...hourly.map((r) => stamp(r.Time)));
  const days = [...new Set(daily.map((r) => stamp(r.Time)))].sort((a, b) => a - b);

  for (const s of stations.values()) {
    s.hourly = Array(HOURS).fill(null);
    s.daily = Array(days.length).fill(null);
  }
  for (const r of hourly) {
    const slot = HOURS - 1 - (lastHour - stamp(r.Time)) / 3600;
    const s = stations.get(r.StationNumber);
    if (s && slot >= 0 && number(r.r) != null) s.hourly[slot] = number(r.r);
  }
  for (const r of daily) {
    const s = stations.get(r.StationNumber);
    if (s) s.daily[days.indexOf(stamp(r.Time))] = number(r.rau);
  }
  for (const r of [...tenMinutes].sort((a, b) => stamp(a.Time) - stamp(b.Time))) {
    const s = stations.get(r.StationNumber);
    if (!s || observed - stamp(r.Time) > 1800) continue;
    const set = (key, value) => value != null && (s[key] = value);
    set('temp', number(r.t));
    set('gust', number(r.fx) == null ? null : Math.round(number(r.fx) * 3.6));
    set('vis', number(r.v));
    set('rain10', number(r.r));
  }

  return {
    source: 'HungaroMet Nonprofit Zrt., odp.met.hu',
    generated,
    observed,
    lastHour,
    hourCount: HOURS,
    // A daily total labelled D covers 06 UTC on D to 06 UTC on D+1.
    days: days.map((d) => d + 6 * 3600),
    warnings: alerts,
    stations: [...stations.values()].filter((s) => s.lat && (s.temp != null || s.hourly.some((v) => v != null))),
  };
}

async function main(out) {
  const [meta, hourNames, dayNames, tenMinutes, now, today, tomorrow] = await Promise.all([
    get(`${SYNOP}/10_minutes/station_meta_auto.csv`).then((b) => parseTable(b.toString('utf8'))),
    listing(`${SYNOP}/hourly/csv/`, /^HABP_1H_SYNOP_\d+\.csv\.zip$/),
    listing(`${SYNOP}/daily/csv/`, /^HABP_1D_\d+\.csv\.zip$/),
    get(`${SYNOP}/10_minutes/csv/HABP_10M_SYNOP_LATEST.csv.zip`).then((b) => parseTable(unzip(b).toString('utf8'))),
    warnings('wahx'),
    warnings('wbhx'),
    warnings('wchx'),
  ]);
  const hourly = (await tables(hourNames.slice(-HOURS).map((n) => `${SYNOP}/hourly/csv/${n}`))).flat();
  const daily = (await tables(dayNames.slice(-8).map((n) => `${SYNOP}/daily/csv/${n}`))).flat();

  const data = combine({ meta, tenMinutes, hourly, daily, alerts: { now, today, tomorrow }, generated: Math.floor(Date.now() / 1000) });
  if (data.stations.length < 50) throw new Error(`only ${data.stations.length} stations, keeping the previous file`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(data));
  console.log(`${data.stations.length} stations, ${now.length + today.length + tomorrow.length} warnings -> ${out}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main(process.argv[2] ?? 'public/data/measurements.json');
