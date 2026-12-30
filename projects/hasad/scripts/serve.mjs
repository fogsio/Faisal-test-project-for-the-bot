// Local server for the Hasad tests and a quick preview of the fallback page.
//   MAIN  (default http://127.0.0.1:4188): repository files + /projects/hasad/downloader/
//   OTHER (default http://127.0.0.1:4189): a second "website" with generated test images
// Both ports can be changed with HASAD_MAIN_PORT and HASAD_OTHER_PORT.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  IMAGE_SPECS, MISSING_IMAGE, imageBytes, PAGE_FIXTURE, LOGIN_FIXTURE, NOT_AN_IMAGE_BODY,
} from './fixtures.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const MAIN_PORT = Number(process.env.HASAD_MAIN_PORT || 4188);
const OTHER_PORT = Number(process.env.HASAD_OTHER_PORT || 4189);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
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
  if (!full.startsWith(repoRoot)) return null;
  return full;
}

// COUNTER for the flaky image: only download requests (Sec-Fetch-Dest: empty,
// made by the extension service worker) see one 503 before the image works.
let flakyDownloadAttempts = 0;

async function handleMain(req, res) {
  const url = new URL(req.url, `http://127.0.0.1:${MAIN_PORT}`);
  if (url.pathname === '/__hasad__/proxy') {
    const target = url.searchParams.get('url');
    if (!target || !/^https?:\/\//i.test(target)) return send(res, 400, 'text/plain; charset=utf-8', 'Bad proxy url');
    try {
      const upstream = await fetch(target, { redirect: 'follow' });
      const body = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, {
        'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
      });
      res.end(body);
    } catch (error) {
      send(res, 502, 'text/plain; charset=utf-8', `Proxy error: ${error.message}`);
    }
    return;
  }
  if (url.pathname === '/__hasad__/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (url.pathname.startsWith('/__hasad__/')) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');

  const filePath = safeStaticPath(url.pathname);
  if (!filePath) return send(res, 400, 'text/plain; charset=utf-8', 'Bad path');
  let target = filePath;
  try {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) target = path.join(target, 'index.html');
  } catch {
    return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
  }
  fs.readFile(target, (error, data) => {
    if (error) return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
    const type = MIME[path.extname(target).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    res.end(data);
  });
}

function handleOther(req, res) {
  const url = new URL(req.url, `http://127.0.0.1:${OTHER_PORT}`);
  const pathname = url.pathname;

  if (pathname === '/__hasad__/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (pathname === '/__hasad__/page.html') return send(res, 200, 'text/html; charset=utf-8', PAGE_FIXTURE);
  if (pathname === '/__hasad__/login.html') return send(res, 200, 'text/html; charset=utf-8', LOGIN_FIXTURE);
  if (pathname === '/__hasad__/not-an-image') return send(res, 200, 'text/html; charset=utf-8', NOT_AN_IMAGE_BODY);

  if (pathname.startsWith('/__hasad__/images/')) {
    const name = pathname.slice('/__hasad__/images/'.length);
    if (name === MISSING_IMAGE) return send(res, 404, 'text/html; charset=utf-8', NOT_AN_IMAGE_BODY);
    if (!(name in IMAGE_SPECS)) return send(res, 404, 'text/plain; charset=utf-8', 'No such image');
    if (name === 'flaky-720x480.png' && req.headers['sec-fetch-dest'] === 'empty') {
      flakyDownloadAttempts += 1;
      if (flakyDownloadAttempts === 1) return send(res, 503, 'text/plain; charset=utf-8', 'Try again');
    }
    const bytes = imageBytes(name);
    res.writeHead(200, {
      'content-type': 'image/png',
      'content-length': bytes.length,
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    });
    res.end(bytes);
    return;
  }

  if (pathname === '/__hasad__/reset') {
    flakyDownloadAttempts = 0;
    return send(res, 200, 'text/plain; charset=utf-8', 'ok');
  }

  return send(res, 404, 'text/plain; charset=utf-8', 'Not found');
}

const mainServer = http.createServer((req, res) => {
  handleMain(req, res).catch((error) => send(res, 500, 'text/plain; charset=utf-8', `Server error: ${error.message}`));
});
const otherServer = http.createServer((req, res) => {
  try { handleOther(req, res); } catch (error) { send(res, 500, 'text/plain; charset=utf-8', `Server error: ${error.message}`); }
});

mainServer.listen(MAIN_PORT, '127.0.0.1', () => {
  otherServer.listen(OTHER_PORT, '127.0.0.1', () => {
    console.log(`Hasad server ready:`);
    console.log(`  main  http://127.0.0.1:${MAIN_PORT}/projects/hasad/downloader/`);
    console.log(`  other http://127.0.0.1:${OTHER_PORT}/__hasad__/page.html`);
  });
});

function shutdown() {
  mainServer.close();
  otherServer.close();
  setTimeout(() => process.exit(0), 100);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
