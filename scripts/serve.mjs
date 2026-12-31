// What:  a small static file server for local development, on port 3000.
// Why:   browsers refuse to load JavaScript modules from file://, and a normal
//        server may let the browser cache old code. This one sends no-store.
// Where: run by `npm start`, and imported by test/serve.test.js. It needs only
//        Node. GitHub Pages does the serving in production, so this never ships.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';

const PORT = 3000;
const HOST = '127.0.0.1'; // this machine only, not the local network

// Only these are part of the site. Everything else (PLAN.md, .git, tests) gets
// a 404. test/publish.test.js checks that publish.yml deploys the same list.
export const SITE_ENTRIES = new Set(['index.html', 'styles.css', 'src', 'data', 'fonts']);

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

// Missing file, directory, file used as a directory, and a null byte in the path.
const NOT_FOUND_CODES = new Set(['ENOENT', 'EISDIR', 'ENOTDIR', 'ERR_INVALID_ARG_VALUE']);

// Returns the file to read, or null if the path is not part of the site.
// Throws if the URL is malformed.
function siteFile(root, url) {
  const path = decodeURIComponent(new URL(url, 'http://localhost').pathname);
  const file = resolve(root, `.${path === '/' ? '/index.html' : path}`);
  // Check after resolving, so every spelling of "../" has already been applied.
  // A path outside root starts with "..", which is not a site entry.
  return SITE_ENTRIES.has(relative(root, file).split(sep)[0]) ? file : null;
}

export function createSiteServer(root) {
  return createServer(async (req, res) => {
    const reply = (status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(body); // Node drops the body for HEAD requests
    };

    if (!['GET', 'HEAD'].includes(req.method)) return reply(405, 'Method not allowed');

    let file;
    try {
      file = siteFile(root, req.url);
    } catch {
      return reply(400, 'Bad request');
    }
    if (file === null) return reply(404, 'Not found');

    try {
      reply(200, await readFile(file), CONTENT_TYPES[extname(file)] ?? 'application/octet-stream');
    } catch (error) {
      if (NOT_FOUND_CODES.has(error.code)) return reply(404, 'Not found');
      console.error(error);
      reply(500, 'Server error, see the terminal');
    }
  });
}

// True only when run directly, so importing this file in a test starts nothing.
if (import.meta.main) {
  const server = createSiteServer(join(import.meta.dirname, '..'));
  server.on('error', (error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    console.error(`Port ${PORT} is in use. Find the process: netstat -ano | findstr :${PORT}`);
    process.exit(1);
  });
  server.listen(PORT, HOST, () => console.log(`AI Papers: http://localhost:${PORT}`));
}
