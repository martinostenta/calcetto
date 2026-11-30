import { isAuthConfigured, issueToken, pinMatches } from './_lib/auth.js';
import { clientIp, isBlocked, recordFailure } from './_lib/rateLimit.js';

const FAILURE_DELAY_MS = 400; // rallenta chi prova PIN a ripetizione

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!isAuthConfigured()) return res.status(500).json({ error: 'Server non configurato' });

  const ip = clientIp(req);
  if (isBlocked(ip)) {
    return res.status(429).json({ error: 'Troppi tentativi falliti. Riprova tra qualche minuto.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (!pinMatches(body.pin)) {
    recordFailure(ip);
    await new Promise(resolve => setTimeout(resolve, FAILURE_DELAY_MS));
    return res.status(401).json({ error: 'PIN errato' });
  }

  const { token, expiresAt } = issueToken();
  res.json({ ok: true, token, expiresAt });
}
