import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { issueToken, verifyToken, pinMatches, SESSION_TTL_MS } from '../api/_lib/auth.js';
import { isBlocked, recordFailure, resetRateLimit, MAX_FAILURES_PER_IP, WINDOW_MS } from '../api/_lib/rateLimit.js';
import { validateData, shrinkError } from '../api/_lib/validate.js';
import login from '../api/login.js';
import save from '../api/save.js';
import data from '../api/data.js';

// Valori finti, validi solo dentro questi test.
const TEST_PIN = 'pin-di-test-481516';
const TEST_ENV = { ADMIN_PIN: TEST_PIN, GITHUB_TOKEN: 'ghp_token_finto_per_i_test', GITHUB_REPO: 'utente/repo' };

const realFetch = globalThis.fetch;
let savedEnv;

beforeEach(() => {
  savedEnv = { ...process.env };
  delete process.env.SESSION_SECRET;
  Object.assign(process.env, TEST_ENV);
  resetRateLimit();
});
afterEach(() => {
  process.env = savedEnv;
  globalThis.fetch = realFetch;
});

// ─── Finti req/res e finto GitHub ─────────────────────────────────────────────
function mockRes() {
  return {
    statusCode: 200, body: undefined, headers: {},
    status(code) { this.statusCode = code; return this; },
    setHeader(k, v) { this.headers[k] = v; },
    json(body) { this.body = body; return this; },
  };
}
async function call(handler, { method = 'POST', body, token, ip = '1.2.3.4' } = {}) {
  const headers = { 'x-forwarded-for': ip };
  if (token) headers.authorization = 'Bearer ' + token;
  const res = mockRes();
  await handler({ method, body, headers }, res);
  return res;
}

const sample = () => ({
  season: 2026,
  players: [{ id: 'p1', name: 'Uno' }, { id: 'p2', name: 'Due' }],
  matches: [
    { id: 'm1', date: '2026-01-10', season: 2026, type: 'imported',
      stats: {
        p1: { goals: 1, assists: 0, conceded: 0, ownGoals: 0, team: 'A', result: 'W', teamSize: 1 },
        p2: { goals: 0, assists: 0, conceded: 1, ownGoals: 0, team: 'B', result: 'L', teamSize: 1 },
      },
      actions: [{ id: 'a1', type: 'goal', scorerId: 'p1', keeperId: 'p2' }] },
  ],
});

// Finto GitHub in memoria: un solo file con contenuto e SHA.
function fakeGitHub(initial, { failWith, omitContent = false } = {}) {
  const state = { text: JSON.stringify(initial), sha: 'sha-1', puts: [], calls: [] };
  const reply = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  globalThis.fetch = async (url, options = {}) => {
    state.calls.push({ url, method: options.method || 'GET', auth: options.headers?.Authorization });
    if (failWith) return reply(failWith.status, failWith.body);
    if (url.includes('/git/blobs/')) return reply(200, { content: Buffer.from(state.text).toString('base64') });
    if ((options.method || 'GET') === 'GET') {
      return reply(200, { sha: state.sha, content: omitContent ? '' : Buffer.from(state.text).toString('base64') });
    }
    const put = JSON.parse(options.body);
    if (put.sha !== state.sha) return reply(409, { message: 'sha does not match' });
    state.text = Buffer.from(put.content, 'base64').toString('utf-8');
    state.sha = 'sha-' + (state.puts.length + 2);
    state.puts.push(put);
    return reply(200, { content: { sha: state.sha } });
  };
  return state;
}

// ─── Token ────────────────────────────────────────────────────────────────────
test('token: emesso, verificato, e diverso dal PIN', () => {
  const { token, expiresAt } = issueToken(1000);
  assert.equal(expiresAt, 1000 + SESSION_TTL_MS);
  assert.equal(token.includes(TEST_PIN), false);
  assert.equal(verifyToken(token, 2000), true);
});

test('token: scaduto, manomesso o malformato viene rifiutato', () => {
  const { token } = issueToken(1000);
  assert.equal(verifyToken(token, 1000 + SESSION_TTL_MS + 1), false);
  const [payload, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ exp: Date.now() + 1e12 })).toString('base64url');
  assert.equal(verifyToken(forged + '.' + sig), false);
  assert.equal(verifyToken(payload + '.firma-sbagliata'), false);
  assert.equal(verifyToken(payload), false);
  assert.equal(verifyToken(''), false);
  assert.equal(verifyToken(undefined), false);
  assert.equal(verifyToken(TEST_PIN), false); // il vecchio schema (token = PIN) non vale più
});

test('token: cambiare il PIN o il segreto invalida le sessioni', () => {
  const { token } = issueToken();
  process.env.ADMIN_PIN = 'altro-pin';
  assert.equal(verifyToken(token), false);
  process.env.ADMIN_PIN = TEST_PIN;
  assert.equal(verifyToken(token), true);
  process.env.SESSION_SECRET = 'un-altro-segreto';
  assert.equal(verifyToken(token), false);
});

test('pinMatches: senza PIN configurato nessun PIN è valido', () => {
  assert.equal(pinMatches(TEST_PIN), true);
  assert.equal(pinMatches('sbagliato'), false);
  assert.equal(pinMatches(''), false);
  assert.equal(pinMatches(undefined), false);
  assert.equal(pinMatches(481516), false);
  delete process.env.ADMIN_PIN;
  assert.equal(pinMatches(''), false);
  assert.equal(pinMatches(undefined), false);
});

// ─── Rate limit ───────────────────────────────────────────────────────────────
test('rate limit: blocca dopo N fallimenti e si sblocca a fine finestra', () => {
  const t0 = 1_000_000;
  for (let i = 0; i < MAX_FAILURES_PER_IP; i++) {
    assert.equal(isBlocked('9.9.9.9', t0), false);
    recordFailure('9.9.9.9', t0);
  }
  assert.equal(isBlocked('9.9.9.9', t0 + 1), true);
  assert.equal(isBlocked('8.8.8.8', t0 + 1), false); // altri IP non sono coinvolti
  assert.equal(isBlocked('9.9.9.9', t0 + WINDOW_MS + 1), false);
});

// ─── /api/login ───────────────────────────────────────────────────────────────
test('login: metodo sbagliato, PIN errato, PIN mancante', async () => {
  assert.equal((await call(login, { method: 'GET' })).statusCode, 405);
  assert.equal((await call(login, { body: { pin: 'no' } })).statusCode, 401);
  assert.equal((await call(login, { body: undefined, ip: '5.5.5.5' })).statusCode, 401);
});

test('login: PIN corretto restituisce un token valido che non è il PIN', async () => {
  const res = await call(login, { body: { pin: TEST_PIN } });
  assert.equal(res.statusCode, 200);
  assert.notEqual(res.body.token, TEST_PIN);
  assert.equal(verifyToken(res.body.token), true);
});

test('login: dopo troppi errori risponde 429 anche con il PIN giusto', async () => {
  for (let i = 0; i < MAX_FAILURES_PER_IP; i++) {
    assert.equal((await call(login, { body: { pin: 'x' + i }, ip: '7.7.7.7' })).statusCode, 401);
  }
  assert.equal((await call(login, { body: { pin: TEST_PIN }, ip: '7.7.7.7' })).statusCode, 429);
  assert.equal((await call(login, { body: { pin: TEST_PIN }, ip: '6.6.6.6' })).statusCode, 200);
});

test('login: server non configurato', async () => {
  delete process.env.ADMIN_PIN;
  assert.equal((await call(login, { body: { pin: '' } })).statusCode, 500);
});

// ─── Validazione ──────────────────────────────────────────────────────────────
test('validateData: i dati reali del repo sono validi', () => {
  const real = JSON.parse(readFileSync(new URL('../calcetto_data.json', import.meta.url), 'utf-8'));
  assert.equal(validateData(real), null);
});

test('validateData: accetta il campo inactive e le partite senza azioni', () => {
  const d = sample();
  d.players[0].inactive = true;
  delete d.matches[0].actions;
  assert.equal(validateData(d), null);
});

test('validateData: rifiuta i dati malformati', () => {
  const broken = mutate => { const d = sample(); mutate(d); return validateData(d); };
  assert.ok(validateData(null));
  assert.ok(validateData([]));
  assert.ok(broken(d => { delete d.players; }));
  assert.ok(broken(d => { d.season = '2026'; }));
  assert.ok(broken(d => { d.players[0].id = "x');alert(1);('"; }));
  assert.ok(broken(d => { d.players[0].name = '<img src=x onerror=alert(1)>'; }));
  assert.ok(broken(d => { d.players[0].name = '  '; }));
  assert.ok(broken(d => { d.players[1].id = 'p1'; }));
  assert.ok(broken(d => { d.players[0].inactive = 'si'; }));
  assert.ok(broken(d => { d.matches[0].date = '10/01/2026'; }));
  assert.ok(broken(d => { d.matches[0].stats = {}; }));
  assert.ok(broken(d => { d.matches[0].stats.p1.goals = -1; }));
  assert.ok(broken(d => { d.matches[0].stats.p1.goals = 1.5; }));
  assert.ok(broken(d => { d.matches[0].stats.p1.team = 'C'; }));
  assert.ok(broken(d => { d.matches[0].stats.p1.result = 'X'; }));
  assert.ok(broken(d => { d.matches[0].stats.p1.teamSize = 0; }));
  assert.ok(broken(d => { d.matches[0].actions[0].type = 'rigore'; }));
  assert.ok(broken(d => { d.matches[0].actions[0].scorerId = 'p9'; }));
  assert.ok(broken(d => { d.matches.push({ ...d.matches[0] }); }));
});

test('validateData: una partita non può citare un giocatore rimosso', () => {
  const d = sample();
  d.players.pop();
  assert.match(validateData(d), /non esiste/);
});

test('shrinkError: una eliminazione alla volta e stagione che si sposta al massimo di uno', () => {
  const cur = { season: 2026, players: [1, 2, 3], matches: [1, 2, 3] };
  assert.equal(shrinkError(cur, { season: 2026, players: [1, 2, 3], matches: [1, 2] }), null);
  assert.equal(shrinkError(cur, { season: 2027, players: [1, 2], matches: [1, 2, 3, 4] }), null);
  assert.ok(shrinkError(cur, { season: 2026, players: [1, 2, 3], matches: [1] }));
  assert.ok(shrinkError(cur, { season: 2026, players: [1], matches: [1, 2, 3] }));
  assert.equal(shrinkError(cur, { season: 2025, players: [1, 2, 3], matches: [1, 2] }), null); // eliminata l'unica partita dell'anno nuovo
  assert.ok(shrinkError(cur, { season: 2024, players: [1, 2, 3], matches: [1, 2, 3] }));
  assert.ok(shrinkError(cur, { season: 2028, players: [1, 2, 3], matches: [1, 2, 3] }));
});

// ─── /api/save ────────────────────────────────────────────────────────────────
test('save: senza token, con token scaduto o con il PIN al posto del token risponde 401', async () => {
  const gh = fakeGitHub(sample());
  const body = { data: sample(), baseSha: 'sha-1' };
  assert.equal((await call(save, { body })).statusCode, 401);
  assert.equal((await call(save, { body, token: TEST_PIN })).statusCode, 401);
  assert.equal((await call(save, { body, token: issueToken(Date.now() - SESSION_TTL_MS - 1).token })).statusCode, 401);
  assert.equal(gh.calls.length, 0); // GitHub non viene nemmeno contattato
});

test('save: salva, usa la versione di partenza e restituisce quella nuova', async () => {
  const gh = fakeGitHub(sample());
  const next = sample();
  next.players.push({ id: 'p3', name: 'Tre' });
  const res = await call(save, { body: { data: next, baseSha: 'sha-1' }, token: issueToken().token });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.sha, 'sha-2');
  assert.equal(gh.puts.length, 1);
  assert.equal(gh.puts[0].sha, 'sha-1');
  assert.deepEqual(JSON.parse(gh.text), next);
  assert.ok(gh.calls.every(c => c.auth === 'token ' + TEST_ENV.GITHUB_TOKEN));
});

test('save: dati cambiati sul server, risponde 409 e non scrive nulla', async () => {
  const gh = fakeGitHub(sample());
  const res = await call(save, { body: { data: sample(), baseSha: 'sha-vecchio' }, token: issueToken().token });
  assert.equal(res.statusCode, 409);
  assert.equal(gh.puts.length, 0);
});

test('save: senza baseSha (client vecchio) risponde 409 e non scrive nulla', async () => {
  const gh = fakeGitHub(sample());
  const token = issueToken().token;
  assert.equal((await call(save, { body: { data: sample() }, token })).statusCode, 409);
  assert.equal((await call(save, { body: sample(), token })).statusCode, 409); // formato del vecchio client
  assert.equal(gh.puts.length, 0);
});

test('save: dati non validi, risponde 400 e non contatta GitHub', async () => {
  const gh = fakeGitHub(sample());
  const bad = sample();
  bad.matches[0].stats.p1.team = 'Z';
  const res = await call(save, { body: { data: bad, baseSha: 'sha-1' }, token: issueToken().token });
  assert.equal(res.statusCode, 400);
  assert.equal(gh.calls.length, 0);
});

test('save: blocca le cancellazioni di massa, a meno che sia un\'importazione', async () => {
  const big = sample();
  for (let i = 2; i <= 4; i++) big.matches.push({ ...big.matches[0], id: 'm' + i });
  const gh = fakeGitHub(big);
  const token = issueToken().token;

  const blocked = await call(save, { body: { data: sample(), baseSha: 'sha-1' }, token });
  assert.equal(blocked.statusCode, 422);
  assert.equal(gh.puts.length, 0);

  const allowed = await call(save, { body: { data: sample(), baseSha: 'sha-1', allowShrink: true }, token });
  assert.equal(allowed.statusCode, 200);
  assert.equal(JSON.parse(gh.text).matches.length, 1);
});

test('save: token GitHub scaduto, l\'errore dice cosa fare', async () => {
  fakeGitHub(sample(), { failWith: { status: 401, body: { message: 'Bad credentials' } } });
  const res = await call(save, { body: { data: sample(), baseSha: 'sha-1' }, token: issueToken().token });
  assert.equal(res.statusCode, 500);
  assert.match(res.body.error, /token GitHub/i);
  assert.match(res.body.error, /GITHUB_TOKEN/);
});

test('save: scrittura concorrente tra lettura e scrittura, risponde 409', async () => {
  const gh = fakeGitHub(sample());
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const res = await inner(url, options);
    if ((options.method || 'GET') === 'GET') gh.sha = 'sha-di-un-altro'; // qualcuno scrive subito dopo la lettura
    return res;
  };
  const res = await call(save, { body: { data: sample(), baseSha: 'sha-1' }, token: issueToken().token });
  assert.equal(res.statusCode, 409);
  assert.equal(gh.puts.length, 0);
});

// ─── /api/data ────────────────────────────────────────────────────────────────
test('data: richiede il token e non va in cache', async () => {
  fakeGitHub(sample());
  assert.equal((await call(data, { method: 'GET' })).statusCode, 401);
  assert.equal((await call(data, { method: 'POST', token: issueToken().token })).statusCode, 405);
  const res = await call(data, { method: 'GET', token: issueToken().token });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.body.sha, 'sha-1');
  assert.deepEqual(res.body.data, sample());
});

test('data: file oltre 1 MB, legge il contenuto dal blob', async () => {
  const gh = fakeGitHub(sample(), { omitContent: true });
  const res = await call(data, { method: 'GET', token: issueToken().token });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data, sample());
  assert.ok(gh.calls.some(c => c.url.includes('/git/blobs/sha-1')));
});

test('data: errore GitHub riportato in chiaro', async () => {
  fakeGitHub(sample(), { failWith: { status: 404, body: { message: 'Not Found' } } });
  const res = await call(data, { method: 'GET', token: issueToken().token });
  assert.equal(res.statusCode, 500);
  assert.match(res.body.error, /GITHUB_REPO/);
});
