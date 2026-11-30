// Sessione admin: il PIN viene verificato una volta sola al login, poi il client
// usa un token firmato (HMAC-SHA256) con scadenza. Il PIN non lascia mai il server.
import crypto from 'node:crypto';

export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 ore

// La chiave di firma dipende da un segreto ad alta entropia (SESSION_SECRET, o in
// mancanza il GITHUB_TOKEN) e dal PIN: cambiare il PIN invalida tutte le sessioni,
// e un token intercettato non permette di ricavare il PIN per tentativi.
function signingKey() {
  const secret = process.env.SESSION_SECRET || process.env.GITHUB_TOKEN;
  const pin = process.env.ADMIN_PIN;
  if (!secret || !pin) return null;
  return crypto.createHmac('sha256', secret).update('calcetto-session-v1:' + pin).digest();
}

function sign(payload, key) {
  return crypto.createHmac('sha256', key).update(payload).digest('base64url');
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export function isAuthConfigured() { return signingKey() !== null; }

// Confronto a tempo costante. Senza PIN configurato nessun PIN è valido.
export function pinMatches(pin) {
  const expected = process.env.ADMIN_PIN;
  if (!expected || typeof pin !== 'string' || !pin) return false;
  return safeEqual(pin, expected);
}

export function issueToken(now = Date.now()) {
  const key = signingKey();
  if (!key) throw new Error('Autenticazione non configurata');
  const expiresAt = now + SESSION_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ exp: expiresAt })).toString('base64url');
  return { token: payload + '.' + sign(payload, key), expiresAt };
}

export function verifyToken(token, now = Date.now()) {
  const key = signingKey();
  if (!key || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  if (!safeEqual(parts[1], sign(parts[0], key))) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf-8'));
    return typeof exp === 'number' && exp > now;
  } catch {
    return false;
  }
}

export function bearerToken(req) {
  const h = (req.headers && req.headers.authorization) || '';
  return h.startsWith('Bearer ') ? h.slice(7) : '';
}

export function isAuthorized(req, now = Date.now()) {
  return verifyToken(bearerToken(req), now);
}
