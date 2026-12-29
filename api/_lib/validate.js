// Validazione dei dati prima di scriverli nel repo. Il client è comodo ma non
// affidabile: qui si garantisce che nel file finisca solo materiale ben formato.
const ID_RE = /^[A-Za-z0-9_]{1,40}$/;       // gli id finiscono dentro attributi HTML
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NAME_FORBIDDEN = /[<>&"]/;            // i nomi finiscono dentro l'HTML
const NAME_MAX = 30;
const MAX_PLAYERS = 500;
const MAX_MATCHES = 5000;
const MAX_STAT = 99;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = v => Number.isInteger(v) && v >= 0 && v <= MAX_STAT;
const isSeason = v => Number.isInteger(v) && v >= 2000 && v <= 2100;

// Restituisce il messaggio del primo errore trovato, o null se i dati sono validi.
export function validateData(d) {
  if (!isObject(d)) return 'Dati non validi';
  if (!Array.isArray(d.players) || !Array.isArray(d.matches)) return 'Mancano giocatori o partite';
  if (!isSeason(d.season)) return 'Stagione non valida';
  if (d.players.length > MAX_PLAYERS || d.matches.length > MAX_MATCHES) return 'Troppi giocatori o partite';

  const playerIds = new Set();
  for (const p of d.players) {
    if (!isObject(p) || typeof p.id !== 'string' || !ID_RE.test(p.id)) return 'Giocatore con id non valido';
    if (playerIds.has(p.id)) return `Giocatore duplicato: ${p.id}`;
    playerIds.add(p.id);
    if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > NAME_MAX || NAME_FORBIDDEN.test(p.name)) {
      return `Nome giocatore non valido (${p.id})`;
    }
    if (p.inactive !== undefined && typeof p.inactive !== 'boolean') return `Campo "inactive" non valido (${p.id})`;
  }

  const matchIds = new Set();
  for (const m of d.matches) {
    if (!isObject(m) || typeof m.id !== 'string' || !ID_RE.test(m.id)) return 'Partita con id non valido';
    const where = `partita ${m.id}`;
    if (matchIds.has(m.id)) return `Partita duplicata: ${m.id}`;
    matchIds.add(m.id);
    if (typeof m.date !== 'string' || !DATE_RE.test(m.date) || isNaN(new Date(m.date + 'T12:00:00'))) return `Data non valida (${where})`;
    if (!isSeason(m.season)) return `Stagione non valida (${where})`;
    if (!isObject(m.stats) || !Object.keys(m.stats).length) return `Statistiche mancanti (${where})`;

    for (const [pid, ps] of Object.entries(m.stats)) {
      if (!playerIds.has(pid)) return `La ${where} cita un giocatore che non esiste (${pid})`;
      if (!isObject(ps)) return `Statistiche non valide (${where})`;
      if (![ps.goals, ps.assists, ps.conceded, ps.ownGoals].every(isCount)) return `Numeri non validi (${where})`;
      if (ps.team !== 'A' && ps.team !== 'B') return `Squadra non valida (${where})`;
      if (!['W', 'D', 'L'].includes(ps.result)) return `Risultato non valido (${where})`;
      if (!Number.isInteger(ps.teamSize) || ps.teamSize < 1 || ps.teamSize > 30) return `Dimensione squadra non valida (${where})`;
    }

    if (m.actions !== undefined) {
      if (!Array.isArray(m.actions)) return `Azioni non valide (${where})`;
      for (const a of m.actions) {
        if (!isObject(a) || (a.type !== 'goal' && a.type !== 'owngoal')) return `Azione non valida (${where})`;
        if (!m.stats[a.scorerId]) return `Azione con marcatore fuori partita (${where})`;
        if (a.assistId !== undefined && !m.stats[a.assistId]) return `Azione con assist fuori partita (${where})`;
        if (a.keeperId !== undefined && !m.stats[a.keeperId]) return `Azione con portiere fuori partita (${where})`;
      }
    }
  }
  return null;
}

// Protezione dalle cancellazioni accidentali: dall'interfaccia si elimina una
// partita o un giocatore alla volta e la stagione si sposta al massimo di uno: avanti
// con la prima partita dell'anno nuovo, indietro se quella partita viene eliminata o
// ridatata. Qualsiasi salto più grande è quasi certamente un errore, a meno che sia
// un'importazione esplicita.
export function shrinkError(current, next) {
  if (next.matches.length < current.matches.length - 1) {
    return `Il salvataggio eliminerebbe ${current.matches.length - next.matches.length} partite in un colpo solo: bloccato.`;
  }
  if (next.players.length < current.players.length - 1) {
    return `Il salvataggio eliminerebbe ${current.players.length - next.players.length} giocatori in un colpo solo: bloccato.`;
  }
  if (Math.abs(next.season - current.season) > 1) {
    return `Cambio di stagione anomalo (da ${current.season} a ${next.season}): bloccato.`;
  }
  return null;
}
