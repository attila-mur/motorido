// Tiny static server for local development: npm run dev
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../public', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp4': 'video/mp4' };
const port = Number(process.env.PORT) || 5180;

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = normalize(join(root, path.endsWith('/') ? `${path}index.html` : path));
  try {
    if (!file.startsWith(root + sep)) throw new Error('outside root');
    const body = await readFile(file);
    const type = types[extname(file)] ?? 'application/octet-stream';
    const headers = { 'content-type': type.startsWith('text') ? `${type}; charset=utf-8` : type, 'cache-control': 'no-store', 'accept-ranges': 'bytes' };
    // Browsers need byte ranges to loop a video.
    const [, from, to] = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/) ?? [];
    if (from === undefined) return void res.writeHead(200, headers).end(body);
    const end = Math.min(to ? Number(to) : Infinity, body.length - 1);
    res.writeHead(206, { ...headers, 'content-range': `bytes ${from}-${end}/${body.length}` }).end(body.subarray(Number(from), end + 1));
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
