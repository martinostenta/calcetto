import { isAuthorized } from './_lib/auth.js';
import { GitHubError, describeGitHubError, readDataFile, writeDataFile } from './_lib/github.js';
import { shrinkError, validateData } from './_lib/validate.js';

const CONFLICT_MSG = 'I dati sul server sono cambiati dopo che li hai caricati. Ricarica e ripeti la modifica.';

// Body: { data, baseSha, allowShrink? }
//   baseSha     = versione dei dati da cui è partito il client (da /api/data o da un save precedente)
//   allowShrink = true solo per l'importazione di un backup, che sostituisce tutto
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!isAuthorized(req)) return res.status(401).json({ error: 'Non autorizzato' });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const { data, baseSha, allowShrink } = body;
  if (typeof baseSha !== 'string' || !baseSha) {
    return res.status(409).json({ error: 'Versione dei dati mancante: ricarica la pagina e riprova.' });
  }
  const invalid = validateData(data);
  if (invalid) return res.status(400).json({ error: 'Dati non validi: ' + invalid });

  try {
    const current = await readDataFile();
    if (current.sha !== baseSha) return res.status(409).json({ error: CONFLICT_MSG });

    if (allowShrink !== true) {
      const shrink = shrinkError(JSON.parse(current.text), data);
      if (shrink) return res.status(422).json({ error: shrink });
    }

    const message = `Aggiorna dati calcetto — ${new Date().toISOString().split('T')[0]}`;
    const { sha } = await writeDataFile(JSON.stringify(data, null, 2), baseSha, message);
    res.json({ ok: true, sha });
  } catch (e) {
    // 409 da GitHub: qualcun altro ha scritto tra la nostra lettura e la scrittura.
    if (e instanceof GitHubError && e.status === 409) return res.status(409).json({ error: CONFLICT_MSG });
    res.status(500).json({ error: describeGitHubError(e) });
  }
}
