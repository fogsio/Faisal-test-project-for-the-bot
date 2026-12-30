// Local static server for preview and the Playwright tests.
// Serves the repository root so the app is at /projects/lawha/ like on GitHub Pages.
// Port: LAWHA_PORT (default 4190).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const PORT = Number(process.env.LAWHA_PORT || 4190);
const APP_PATH = '/projects/lawha/';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, status, type, body) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function safeStaticPath(urlPath) {
  let decoded;
  try { decoded = decodeURIComponent(urlPath); } catch { return null; }
  const normalized = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(repoRoot, normalized);
  if (full !== repoRoot && !full.startsWith(repoRoot + path.sep)) return null;
  return full;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === APP_PATH.slice(0, -1)) {
    res.writeHead(301, { location: APP_PATH });
    res.end();
    return;
  }
  const filePath = safeStaticPath(url.pathname);
  if (!filePath) return send(res, 400, 'text/plain; charset=utf-8', 'Bad path');
  let target = filePath;
  try {
    if (fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
  } catch {
    return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  }
  fs.readFile(target, (error, data) => {
    if (error) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
    const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Lawha server ready: http://127.0.0.1:${PORT}${APP_PATH}`);
});

function shutdown() {
  server.close();
  setTimeout(() => process.exit(0), 100);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
