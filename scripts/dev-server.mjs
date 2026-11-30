// Server locale di sviluppo: `npm run dev`, poi http://localhost:8124
//
// Serve la pagina ed esegue le VERE funzioni di api/ contro un finto GitHub tenuto
// in memoria. I dati partono da una copia di calcetto_data.json: qualunque cosa si
// salvi da qui resta in memoria e sparisce alla chiusura. Né il file reale né il
// repo vengono mai toccati.
//
// PIN admin locale: quello qui sotto (vale solo per questo server).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8124;
const LOCAL_PIN = 'pin-locale-2468';

process.env.ADMIN_PIN = LOCAL_PIN;
process.env.GITHUB_TOKEN = 'token-finto-solo-locale';
process.env.GITHUB_REPO = 'locale/calcetto';

// ─── Finto GitHub: un solo file, con contenuto e SHA ──────────────────────────
const store = { text: readFileSync(path.join(ROOT, 'calcetto_data.json'), 'utf-8'), version: 1 };
const sha = () => 'dev-sha-' + store.version;
const ghReply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

globalThis.fetch = async (url, options = {}) => {
  if (!String(url).startsWith('https://api.github.com/')) return ghReply(404, { message: 'Solo GitHub è simulato' });
  if ((options.method || 'GET') === 'GET') {
    return ghReply(200, { sha: sha(), content: Buffer.from(store.text).toString('base64') });
  }
  const put = JSON.parse(options.body);
  if (put.sha !== sha()) return ghReply(409, { message: 'sha does not match' });
  store.text = Buffer.from(put.content, 'base64').toString('utf-8');
  store.version++;
  console.log(`[finto GitHub] salvataggio n. ${store.version - 1}: "${put.message}"`);
  return ghReply(200, { content: { sha: sha() } });
};

// ─── HTTP ─────────────────────────────────────────────────────────────────────
const API_ROUTES = ['login', 'save', 'data'];
const STATIC_FILES = { '/': 'index.html', '/index.html': 'index.html', '/calcetto-core.js': 'calcetto-core.js' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf-8');
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return raw; }
}

// Adatta la risposta di Node all'interfaccia usata dalle funzioni Vercel.
function vercelRes(res) {
  return {
    status(code) { res.statusCode = code; return this; },
    setHeader(k, v) { res.setHeader(k, v); return this; },
    json(body) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); return this; },
  };
}

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    const apiName = pathname.startsWith('/api/') ? pathname.slice(5) : null;
    if (apiName !== null) {
      if (!API_ROUTES.includes(apiName)) { res.statusCode = 404; return res.end('Not found'); }
      const { default: handler } = await import(pathToFileURL(path.join(ROOT, 'api', apiName + '.js')).href);
      req.body = await readBody(req);
      return await handler(req, vercelRes(res));
    }
    if (pathname === '/calcetto_data.json') {
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      return res.end(store.text);
    }
    const file = STATIC_FILES[pathname];
    if (!file) { res.statusCode = 404; return res.end('Not found'); }
    res.setHeader('Content-Type', MIME[path.extname(file)]);
    res.setHeader('Cache-Control', 'no-store');
    res.end(await readFile(path.join(ROOT, file)));
  } catch (e) {
    console.error(e);
    res.statusCode = 500;
    res.end('Errore del server locale: ' + e.message);
  }
});

server.listen(PORT, () => {
  console.log(`Calcetto in locale: http://localhost:${PORT}`);
  console.log(`PIN admin locale: ${LOCAL_PIN}`);
  console.log('I salvataggi restano in memoria: i dati reali non vengono toccati.');
});
