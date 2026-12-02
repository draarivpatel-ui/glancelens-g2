// serve.mjs - zero-dependency static dev server for GlanceLens.
// `npm run dev` (default 5173) or `--port N` / `--port 0` for ephemeral.

import http from 'node:http';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const rootReal = realpathSync(root);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.ehpk': 'application/octet-stream',
};

const portIdx = process.argv.indexOf('--port');
const port = portIdx >= 0 ? Number(process.argv[portIdx + 1]) : Number(process.env.PORT || 5173);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('invalid port: expected an integer between 0 and 65535');
  process.exit(2);
}

const server = http.createServer((req, res) => {
  let url;
  let pathname;
  try {
    url = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const filePath = normalize(join(rootReal, pathname));
  if (filePath !== rootReal && !filePath.startsWith(rootReal + sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  let st;
  let servedPath;
  try {
    servedPath = realpathSync(filePath);
    if (servedPath !== rootReal && !servedPath.startsWith(rootReal + sep)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    st = statSync(servedPath);
  } catch {
    res.writeHead(404).end('not found');
    return;
  }
  if (st.isDirectory()) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': MIME[extname(servedPath)] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': 'no-store',
  });
  createReadStream(servedPath).pipe(res);
});

server.listen(port, '127.0.0.1', () => {
  const actual = server.address().port;
  console.log(`GlanceLens dev server: http://localhost:${actual}/`);
  console.log(`PORT=${actual}`);
});
