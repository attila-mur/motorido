// Reads classic NetCDF files (format CDF-1 and CDF-2), just enough for HungaroMet model output.
const TYPES = {
  1: [1, (b, o) => b.readInt8(o)], 2: [1, (b, o) => b.readUInt8(o)], 3: [2, (b, o) => b.readInt16BE(o)],
  4: [4, (b, o) => b.readInt32BE(o)], 5: [4, (b, o) => b.readFloatBE(o)], 6: [8, (b, o) => b.readDoubleBE(o)],
};

/** Returns { name: { dims, attrs, read() } }. */
export function parseNetcdf(buf) {
  if (buf.toString('latin1', 0, 3) !== 'CDF' || buf[3] > 2) throw new Error('not a classic NetCDF file');
  const wide = buf[3] === 2;
  let at = 4;
  const int = () => { at += 4; return buf.readInt32BE(at - 4); };
  const name = () => { const n = int(); const s = buf.toString('utf8', at, at + n); at += Math.ceil(n / 4) * 4; return s; };
  const list = (item) => { at += 4; return Array.from({ length: int() }, item); };
  const attribute = () => {
    const key = name();
    const type = int();
    const n = int();
    const [size, get] = TYPES[type];
    const value = type === 2 ? buf.toString('utf8', at, at + n) : Array.from({ length: n }, (_, i) => get(buf, at + i * size));
    at += Math.ceil((n * size) / 4) * 4;
    return [key, value];
  };

  const records = int();
  const dims = list(() => ({ name: name(), size: int() }));
  list(attribute);
  const vars = {};
  list(() => {
    const key = name();
    const ids = Array.from({ length: int() }, int);
    const attrs = Object.fromEntries(list(attribute));
    const type = int();
    at += 4; // size in bytes, follows from the dimensions
    const begin = wide ? Number(buf.readBigInt64BE(at)) : buf.readInt32BE(at);
    at += wide ? 8 : 4;
    const shape = ids.map((id) => dims[id].size || records);
    const [size, get] = TYPES[type];
    vars[key] = {
      dims: ids.map((id, i) => [dims[id].name, shape[i]]),
      attrs,
      // Records of several variables may be interleaved, but these files hold a single record.
      read: () => Array.from({ length: shape.reduce((a, b) => a * b, 1) }, (_, i) => get(buf, begin + i * size)),
    };
  });
  return vars;
}
