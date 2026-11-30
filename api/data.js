// Dati aggiornati letti direttamente dal repo, con la loro versione (SHA).
// Serve all'admin: il file statico servito dal sito può essere indietro di un
// deploy, e salvare partendo da dati vecchi cancellerebbe le ultime modifiche.
import { isAuthorized } from './_lib/auth.js';
import { describeGitHubError, readDataFile } from './_lib/github.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!isAuthorized(req)) return res.status(401).json({ error: 'Non autorizzato' });

  res.setHeader('Cache-Control', 'no-store');
  try {
    const { sha, text } = await readDataFile();
    res.json({ ok: true, sha, data: JSON.parse(text) });
  } catch (e) {
    res.status(500).json({ error: describeGitHubError(e) });
  }
}
