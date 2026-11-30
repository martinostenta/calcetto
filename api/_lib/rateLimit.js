// Limite ai tentativi di login falliti. Lo stato è in memoria dell'istanza
// serverless: frena chi prova PIN a raffica, ma non è una garanzia assoluta
// (istanze diverse non condividono il contatore). La difesa vera resta un PIN
// lungo, più una regola di rate limit sul firewall di Vercel.
export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_FAILURES_PER_IP = 5;
export const MAX_FAILURES_GLOBAL = 40; // anche cambiando IP, per istanza

const failures = new Map(); // ip -> [timestamp, ...]
let globalFailures = [];

function recent(list, now) { return list.filter(t => now - t < WINDOW_MS); }

export function clientIp(req) {
  const h = req.headers || {};
  const fwd = String(h['x-real-ip'] || h['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || 'unknown';
}

export function isBlocked(ip, now = Date.now()) {
  globalFailures = recent(globalFailures, now);
  if (globalFailures.length >= MAX_FAILURES_GLOBAL) return true;
  const list = recent(failures.get(ip) || [], now);
  if (list.length) failures.set(ip, list); else failures.delete(ip);
  return list.length >= MAX_FAILURES_PER_IP;
}

export function recordFailure(ip, now = Date.now()) {
  failures.set(ip, [...recent(failures.get(ip) || [], now), now]);
  globalFailures = [...recent(globalFailures, now), now];
}

export function resetRateLimit() {
  failures.clear();
  globalFailures = [];
}
