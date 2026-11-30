// Lettura e scrittura di calcetto_data.json nel repo tramite le API di GitHub.
const API = 'https://api.github.com';
const DATA_PATH = 'calcetto_data.json';

export class GitHubError extends Error {
  constructor(status, body) {
    super(`GitHub ${status}: ${body}`);
    this.status = status;
    this.body = body;
  }
}

// Messaggio leggibile per l'admin a partire da un errore GitHub.
export function describeGitHubError(e) {
  if (!(e instanceof GitHubError)) return 'Errore server: ' + e.message;
  if (e.status === 401) return 'Il token GitHub del server è scaduto o non valido: va rinnovato nelle variabili d\'ambiente di Vercel (GITHUB_TOKEN).';
  if (e.status === 403) return 'GitHub ha rifiutato la richiesta (permessi del token o limite di richieste): ' + e.body;
  if (e.status === 404) return 'File dati o repository non trovato su GitHub: controlla GITHUB_REPO e i permessi del token.';
  return `Errore GitHub (${e.status}): ${e.body}`;
}

function config() {
  const token = process.env.GITHUB_TOKEN, repo = process.env.GITHUB_REPO;
  if (!token || !repo) throw new Error('GITHUB_TOKEN o GITHUB_REPO non configurati');
  return { token, repo };
}

async function gh(path, options = {}) {
  const { token } = config();
  const res = await fetch(API + path, {
    ...options,
    headers: {
      Authorization: `token ${token}`,
      'User-Agent': 'calcetto-app',
      Accept: 'application/vnd.github+json',
      ...(options.headers || {}),
    },
  });
  if (!res.ok) throw new GitHubError(res.status, await res.text());
  return res.json();
}

// Contenuto attuale del file dati e relativo SHA (la "versione" del file).
export async function readDataFile() {
  const { repo } = config();
  const file = await gh(`/repos/${repo}/contents/${DATA_PATH}`);
  let base64 = file.content;
  // Oltre 1 MB l'API "contents" non include il contenuto: si legge il blob.
  if (!base64) base64 = (await gh(`/repos/${repo}/git/blobs/${file.sha}`)).content;
  return { sha: file.sha, text: Buffer.from(base64, 'base64').toString('utf-8') };
}

// Scrive il file solo se `sha` è ancora la versione corrente: in caso contrario
// GitHub risponde 409 e nessuna modifica altrui viene sovrascritta.
export async function writeDataFile(text, sha, message) {
  const { repo } = config();
  const out = await gh(`/repos/${repo}/contents/${DATA_PATH}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: Buffer.from(text, 'utf-8').toString('base64'), sha }),
  });
  return { sha: out.content.sha };
}
