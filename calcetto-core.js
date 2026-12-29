// Logica pura dell'app calcetto: punteggi, classifiche, profili, squadre.
// Nessun accesso a DOM, rete o storage: tutto qui è testabile con `npm test`.
// Nel browser è uno script classico (le funzioni sono globali per index.html);
// in Node viene esportato in fondo al file.
'use strict';

// ─── PUNTEGGIO ────────────────────────────────────────────────────────────────
const PT = { PRESENCE: 10, GOAL: 5, ASSIST: 3, CONCEDED: -1, OWN_GOAL: -3, WIN: 60, DRAW: 30 };

// Punti (non arrotondati) di un giocatore in una partita, dalle sue stats.
// Il bonus vittoria/pareggio è diviso per la dimensione della squadra.
function matchPoints(ps) {
  const size = ps.teamSize > 0 ? ps.teamSize : 1;
  const bonus = ps.result === 'W' ? PT.WIN / size : ps.result === 'D' ? PT.DRAW / size : 0;
  return PT.PRESENCE +
    (ps.goals || 0) * PT.GOAL + (ps.assists || 0) * PT.ASSIST +
    (ps.conceded || 0) * PT.CONCEDED + (ps.ownGoals || 0) * PT.OWN_GOAL + bonus;
}

// Risultato di una partita salvata: i gol di una squadra sono i suoi gol
// più gli autogol degli avversari.
function matchScore(m) {
  let sA = 0, sB = 0;
  Object.values(m.stats || {}).forEach(ps => {
    if (ps.team === 'A') { sA += ps.goals || 0; sB += ps.ownGoals || 0; }
    else                 { sB += ps.goals || 0; sA += ps.ownGoals || 0; }
  });
  return { sA, sB };
}

// MVP: chi ha fatto più punti nella partita (i pari merito sono tutti MVP).
function matchMvp(m) {
  let mvpIds = [], mvpPts = -Infinity;
  Object.entries(m.stats || {}).forEach(([pid, ps]) => {
    const pts = matchPoints(ps);
    if (pts > mvpPts)        { mvpPts = pts; mvpIds = [pid]; }
    else if (pts === mvpPts) { mvpIds.push(pid); }
  });
  return { mvpIds, mvpPts };
}

// ─── STAGIONI ─────────────────────────────────────────────────────────────────
// season === null (o undefined) significa "tutte le stagioni".
function matchesOfSeason(matches, season) {
  return season == null ? matches : matches.filter(m => m.season === season);
}

// Stagioni presenti nei dati più quella corrente, dalla più recente.
function seasonList(matches, currentSeason) {
  const set = new Set(matches.map(m => m.season));
  if (currentSeason != null) set.add(currentSeason);
  return [...set].sort((a, b) => b - a);
}

// La stagione di una partita è l'anno della sua data: nessun interruttore da
// ricordarsi a fine anno, e correggere la data sposta anche la stagione.
function seasonOfDate(dateStr) { return Number(dateStr.slice(0, 4)); }

// Stagione in corso: la più recente che ha partite. Senza partite resta `fallback`.
// La stagione nuova si apre quindi da sola con la sua prima partita.
function currentSeason(matches, fallback) {
  return matches.length ? Math.max(...matches.map(m => m.season)) : fallback;
}

// Intercetta gli anni palesemente sbagliati (es. 2072 al posto di 2027): sono
// ammesse le stagioni già presenti e quella successiva all'ultima.
// Restituisce il messaggio d'errore, o null se la data va bene.
function matchDateSeasonError(dateStr, matches, season) {
  const year = seasonOfDate(dateStr);
  const known = seasonList(matches, season);
  const min = known[known.length - 1], max = known[0] + 1;
  return year < min || year > max ? `L'anno ${year} non sembra corretto: sono ammesse date dal ${min} al ${max}.` : null;
}

function byDateAsc(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }

// ─── CLASSIFICA ───────────────────────────────────────────────────────────────
const FORM_LENGTH = 5; // quante partite recenti mostra la "forma"

// mvps = volte MVP; form = ultimi risultati ('W'/'D'/'L'), dal più vecchio al più recente.
function emptyStanding(id, name) {
  return { id, name, points: 0, goals: 0, assists: 0, conceded: 0, ownGoals: 0, played: 0, wins: 0, draws: 0, losses: 0, mvps: 0, form: [] };
}

function addToStanding(row, ps) {
  row.played++;
  row.points   += matchPoints(ps);
  row.goals    += ps.goals || 0;
  row.assists  += ps.assists || 0;
  row.conceded += ps.conceded || 0;
  row.ownGoals += ps.ownGoals || 0;
  if      (ps.result === 'W') row.wins++;
  else if (ps.result === 'D') row.draws++;
  else                        row.losses++;
  row.form.push(ps.result);
  if (row.form.length > FORM_LENGTH) row.form.shift();
}

// Classifica della stagione (null = tutte). I punti restano non arrotondati:
// si arrotonda solo in visualizzazione, così classifica, profilo e grafico coincidono.
function calculateStandings(players, matches, season) {
  const s = {};
  players.forEach(p => { s[p.id] = emptyStanding(p.id, p.name); });
  matchesOfSeason(matches, season).slice().sort(byDateAsc).forEach(m => {
    Object.entries(m.stats || {}).forEach(([pid, ps]) => { if (s[pid]) addToStanding(s[pid], ps); });
    matchMvp(m).mvpIds.forEach(pid => { if (s[pid]) s[pid].mvps++; });
  });
  return Object.values(s).filter(p => p.played > 0).sort((a, b) => b.points - a.points);
}

// Di quante posizioni è salito (+) o sceso (-) ogni giocatore con l'ultima partita
// della stagione, nella classifica per punti. Chi è entrato in classifica proprio
// con l'ultima partita non compare.
function rankChanges(players, matches, season) {
  const sm = matchesOfSeason(matches, season).slice().sort(byDateAsc);
  if (sm.length < 2) return {};
  const before = {};
  calculateStandings(players, sm.slice(0, -1), null).forEach((r, i) => { before[r.id] = i + 1; });
  const out = {};
  calculateStandings(players, sm, null).forEach((r, i) => { if (r.id in before) out[r.id] = before[r.id] - (i + 1); });
  return out;
}

// Valore di ogni colonna ordinabile (classifica e tabella compagni).
const STANDING_VALUE = {
  name:        r => r.name,
  points:      r => r.points,
  goals:       r => r.goals,
  assists:     r => r.assists,
  conceded:    r => r.conceded,
  ownGoals:    r => r.ownGoals,
  played:      r => r.played,
  wins:        r => r.wins,
  draws:       r => r.draws,
  losses:      r => r.losses,
  mvps:        r => r.mvps,
  avgPoints:   r => r.played ? r.points / r.played : 0,
  avgGoals:    r => r.played ? r.goals / r.played : 0,
  avgAssists:  r => r.played ? r.assists / r.played : 0,
  avgConceded: r => r.played ? r.conceded / r.played : 0,
  winPct:      r => r.played ? r.wins / r.played : 0,
};

// Ordina una copia delle righe per colonna. dir: -1 decrescente, 1 crescente.
// A parità di valore vince chi ha più punti, poi l'ordine alfabetico.
function sortStandings(rows, key, dir) {
  const val = STANDING_VALUE[key] || STANDING_VALUE.points;
  const d = dir === 1 ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = val(a), vb = val(b);
    const cmp = typeof va === 'string' ? va.localeCompare(vb, 'it') : va - vb;
    return cmp * d || b.points - a.points || a.name.localeCompare(b.name, 'it');
  });
}

// Punti cumulati (arrotondati) di un giocatore partita dopo partita.
// `sortedMatches` deve essere già in ordine di data.
function cumulativePoints(sortedMatches, pid) {
  let cum = 0;
  return sortedMatches.map(m => {
    const ps = m.stats && m.stats[pid];
    if (ps) cum += matchPoints(ps);
    return Math.round(cum);
  });
}

// ─── STORICO ──────────────────────────────────────────────────────────────────
const HIGHLIGHT_MIN_SHARE_PCT = 20; // presenze minime, in % delle partite della stagione

// Serie in corso di un giocatore: +N vittorie di fila, -N sconfitte di fila,
// 0 se l'ultima partita è un pareggio. `resultsNewestFirst` va dalla più recente.
function currentStreak(resultsNewestFirst) {
  const first = resultsNewestFirst[0];
  if (!first || first === 'D') return 0;
  let n = 0;
  while (n < resultsNewestFirst.length && resultsNewestFirst[n] === first) n++;
  return first === 'W' ? n : -n;
}

// Statistiche di stagione mostrate nello Storico. Le classifiche dei giocatori
// (gol, assist, MVP, serie) considerano solo chi ha giocato almeno
// `minSharePct`% delle partite della stagione: altrimenti chi viene due volte
// e vince risulta "in forma".
// Non c'è un "miglior portiere": in porta si ruota e non si sa per quanto tempo,
// quindi i gol subiti a partita misurano soprattutto chi in porta ci sta poco.
//   byGoals / byAssists / byMvp: dal migliore (byMvp solo chi è stato MVP almeno una volta)
//   hot / cold: serie in corso di almeno 2 vittorie / 2 sconfitte
//   wildest: la partita con più gol (autogol compresi)
function seasonHighlights(players, seasonMatches, minSharePct) {
  const pct = minSharePct == null ? HIGHLIGHT_MIN_SHARE_PCT : minSharePct;
  const total = seasonMatches.length;
  const minPlayed = Math.max(1, Math.ceil(total * pct / 100));
  const newestFirst = seasonMatches.slice().sort(byDateAsc).reverse();

  const agg = {};
  players.forEach(p => { agg[p.id] = { id: p.id, name: p.name, goals: 0, assists: 0, mvps: 0, played: 0, results: [] }; });
  let wildest = null;
  newestFirst.forEach(m => {
    Object.entries(m.stats || {}).forEach(([pid, ps]) => {
      const a = agg[pid];
      if (!a) return;
      a.played++;
      a.goals    += ps.goals || 0;
      a.assists  += ps.assists || 0;
      a.results.push(ps.result);
    });
    matchMvp(m).mvpIds.forEach(pid => { if (agg[pid]) agg[pid].mvps++; });
    const { sA, sB } = matchScore(m);
    if (!wildest || sA + sB > wildest.goals) wildest = { match: m, goals: sA + sB, sA, sB };
  });

  const eligible = Object.values(agg).filter(p => p.played >= minPlayed).map(p => {
    const { results, ...row } = p;
    return { ...row, streak: currentStreak(results) };
  });
  const byName = (a, b) => a.name.localeCompare(b.name, 'it');
  return {
    total, minPlayed, minSharePct: pct, eligibleCount: eligible.length,
    byGoals:   eligible.slice().sort((a, b) => b.goals - a.goals || byName(a, b)),
    byAssists: eligible.slice().sort((a, b) => b.assists - a.assists || byName(a, b)),
    byMvp:     eligible.filter(p => p.mvps > 0).sort((a, b) => b.mvps - a.mvps || byName(a, b)),
    hot:       eligible.filter(p => p.streak >= 2).sort((a, b) => b.streak - a.streak || byName(a, b)),
    cold:      eligible.filter(p => p.streak <= -2).sort((a, b) => a.streak - b.streak || byName(a, b)),
    wildest,
  };
}

// Serie di vittorie più lunga dentro una lista di risultati in ordine di tempo.
function longestWinStreak(results) {
  let best = 0, run = 0;
  results.forEach(r => { run = r === 'W' ? run + 1 : 0; if (run > best) best = run; });
  return best;
}

const RECAP_PAIR_MIN_SHARE_PCT = 10; // partite insieme minime per la "coppia più vincente"

// Dati per il riepilogo di fine stagione. I premi individuali seguono la stessa
// soglia di presenze dello Storico (vedi seasonHighlights); ogni voce è null se
// non c'è nessuno che la meriti.
function seasonRecap(players, seasonMatches) {
  const hl = seasonHighlights(players, seasonMatches);
  const sorted = seasonMatches.slice().sort(byDateAsc);
  const standings = calculateStandings(players, sorted, null);
  const eligible = standings.filter(r => r.played >= hl.minPlayed);
  const getName = nameLookup(players);
  const first = list => (list.length ? list[0] : null);

  // Coppia più vincente: % di vittorie nelle partite giocate insieme.
  const pairs = {};
  const results = {};   // risultati per giocatore, in ordine di tempo
  let goals = 0, bestGame = null;
  sorted.forEach(m => {
    const { sA, sB } = matchScore(m);
    goals += sA + sB;
    const byTeam = { A: [], B: [] };
    Object.entries(m.stats || {}).forEach(([pid, ps]) => {
      (byTeam[ps.team] || (byTeam[ps.team] = [])).push(pid);
      (results[pid] || (results[pid] = [])).push(ps.result);
      if (!bestGame || (ps.goals || 0) > bestGame.goals) bestGame = { id: pid, name: getName(pid), goals: ps.goals || 0, date: m.date };
    });
    Object.entries(byTeam).forEach(([team, ids]) => {
      const won = (team === 'A' ? sA > sB : sB > sA) ? 1 : 0;
      for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++) {
          const k = pairKey(ids[i], ids[j]);
          const p = pairs[k] || (pairs[k] = { a: ids[i], b: ids[j], together: 0, wins: 0 });
          p.together++; p.wins += won;
        }
    });
  });
  const pairMin = Math.max(3, Math.ceil(sorted.length * RECAP_PAIR_MIN_SHARE_PCT / 100));
  const bestPair = first(Object.values(pairs).filter(p => p.together >= pairMin)
    .sort((x, y) => y.wins / y.together - x.wins / x.together || y.together - x.together)
    .map(p => ({ names: [getName(p.a), getName(p.b)], together: p.together, wins: p.wins })));

  const streak = first(standings.map(r => ({ name: r.name, length: longestWinStreak(results[r.id] || []) }))
    .filter(x => x.length >= 2).sort((x, y) => y.length - x.length || x.name.localeCompare(y.name, 'it')));

  return {
    matches: sorted.length, players: standings.length, goals,
    minPlayed: hl.minPlayed, minSharePct: hl.minSharePct,
    podium: standings.slice(0, 3),
    topScorer: first(hl.byGoals.filter(p => p.goals > 0)),
    topAssist: first(hl.byAssists.filter(p => p.assists > 0)),
    topMvp: first(hl.byMvp),
    bestAverage: first(eligible.slice().sort((a, b) => b.points / b.played - a.points / a.played)),
    mostPresent: first(standings.slice().sort((a, b) => b.played - a.played || b.points - a.points)),
    bestPair, pairMin,
    longestWinStreak: streak,
    bestGame: bestGame && bestGame.goals > 0 ? bestGame : null,
    wildest: hl.wildest,
  };
}

// Testo di riepilogo di una partita, da incollare in chat. `dateLabel` è la data
// già formattata; `top` sono le prime righe della classifica da citare in fondo.
function matchRecapText(m, players, dateLabel, top) {
  const getName = nameLookup(players);
  const { sA, sB } = matchScore(m);
  const { mvpIds } = matchMvp(m);
  const roster = team => Object.entries(m.stats).filter(([, ps]) => ps.team === team)
    .sort((a, b) => (b[1].goals || 0) - (a[1].goals || 0))
    .map(([pid, ps]) => getName(pid) + (ps.goals ? ` (${ps.goals})` : '')).join(', ');
  const ownGoals = Object.entries(m.stats).filter(([, ps]) => ps.ownGoals > 0).map(([pid]) => getName(pid));
  const lines = [
    `⚽ Calcetto ${dateLabel}`,
    `Squadra A ${sA} - ${sB} Squadra B`,
    '',
    `Squadra A: ${roster('A')}`,
    `Squadra B: ${roster('B')}`,
    `MVP: ${mvpIds.map(getName).join(', ')}`,
  ];
  if (ownGoals.length) lines.push(`Autogol: ${ownGoals.join(', ')}`);
  if (top && top.length) lines.push('', 'Classifica: ' + top.map((r, i) => `${i + 1}. ${r.name} ${Math.round(r.points)}`).join(' · '));
  return lines.join('\n');
}

// ─── PROFILI ──────────────────────────────────────────────────────────────────
function nameLookup(players) {
  const map = {};
  players.forEach(p => { map[p.id] = p.name; });
  return id => map[id] || '?';
}

// Una riga per ogni partita giocata da pid, in ordine di data.
function playerMatchLog(pid, matches) {
  return matches.filter(m => m.stats && m.stats[pid]).sort(byDateAsc).map(m => {
    const ps = m.stats[pid];
    return { date: m.date, goals: ps.goals || 0, assists: ps.assists || 0, conceded: ps.conceded || 0,
             ownGoals: ps.ownGoals || 0, points: matchPoints(ps), result: ps.result, team: ps.team,
             mvp: matchMvp(m).mvpIds.includes(pid) };
  });
}

// Relazioni di pid con gli altri giocatori (vittima, killer, assist, combo...).
// Per ogni voce restituisce tutti i pari merito al primo posto, o null.
function calcPlayerProfile(pid, matches, players) {
  const getName = nameLookup(players);
  const topAll = obj => {
    const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    if (!entries.length) return null;
    const maxVal = entries[0][1];
    return entries.filter(([, v]) => v === maxVal).map(([id, count]) => ({ id, name: getName(id), count }));
  };
  const inc = (obj, key) => { obj[key] = (obj[key] || 0) + 1; };

  const keeperBeaten = {}, killers = {}, assistedTo = {}, assistFrom = {};
  const comboWins = {}, comboLoss = {}, poliLoss = {}, duoPairs = {};

  matches.forEach(m => {
    const mine = m.stats && m.stats[pid];
    if (!mine) return;

    Object.entries(m.stats).forEach(([opid, ops]) => {
      if (opid === pid) return;
      if (ops.team === mine.team && mine.result === 'W') inc(comboWins, opid);
      if (ops.team === mine.team && mine.result === 'L') inc(comboLoss, opid);
      if (ops.team !== mine.team && mine.result === 'L') inc(poliLoss, opid);
    });

    (m.actions || []).forEach(a => {
      if (a.type !== 'goal') return;
      if (a.scorerId === pid && a.keeperId) inc(keeperBeaten, a.keeperId);
      if (a.keeperId === pid && a.scorerId) inc(killers, a.scorerId);
      if (a.assistId === pid && a.scorerId) { inc(assistedTo, a.scorerId); inc(duoPairs, a.scorerId); }
      if (a.scorerId === pid && a.assistId) { inc(assistFrom, a.assistId); inc(duoPairs, a.assistId); }
    });
  });

  return {
    keeperBeaten: topAll(keeperBeaten),
    killer:       topAll(killers),
    assistedTo:   topAll(assistedTo),
    assistFrom:   topAll(assistFrom),
    combo:        topAll(comboWins),
    comboLoss:    topAll(comboLoss),
    poli:         topAll(poliLoss),
    duoPair:      topAll(duoPairs),
  };
}

// Mini-classifica dei compagni: stesse metriche della classifica individuale,
// ma calcolate solo sulle partite giocate INSIEME (stessa squadra) a pid.
// Ordinata per numero di partite insieme (poi per punti).
function calcTeammateStandings(pid, matches, players) {
  const getName = nameLookup(players);
  const agg = {};
  matches.slice().sort(byDateAsc).forEach(m => {
    const mine = m.stats && m.stats[pid];
    if (!mine) return;
    Object.entries(m.stats).forEach(([tid, ps]) => {
      if (tid === pid || ps.team !== mine.team) return; // solo compagni di squadra
      if (!agg[tid]) agg[tid] = emptyStanding(tid, getName(tid));
      addToStanding(agg[tid], ps);
    });
  });
  return Object.values(agg).sort((a, b) => b.played - a.played || b.points - a.points);
}

// Frequenza di gioco di pid con ogni altro giocatore:
//   together = partite nella stessa squadra, against = partite da avversari,
//   shared   = partite in cui erano presenti entrambi (together + against),
//   togetherWins / togetherLosses, againstWins / againstLosses = quante di quelle
//   partite pid ha vinto e perso (il resto sono pareggi).
// `played` è il totale delle partite giocate da pid.
// Ordinata per partite insieme, poi contro, poi nome.
function calcPlayFrequency(pid, matches, players) {
  const getName = nameLookup(players);
  const agg = {};
  let played = 0;
  matches.forEach(m => {
    const mine = m.stats && m.stats[pid];
    if (!mine) return;
    played++;
    Object.entries(m.stats).forEach(([oid, ps]) => {
      if (oid === pid) return;
      if (!agg[oid]) agg[oid] = { id: oid, name: getName(oid), together: 0, against: 0, shared: 0,
                                  togetherWins: 0, togetherLosses: 0, againstWins: 0, againstLosses: 0 };
      const won = mine.result === 'W' ? 1 : 0, lost = mine.result === 'L' ? 1 : 0;
      if (ps.team === mine.team) { agg[oid].together++; agg[oid].togetherWins += won; agg[oid].togetherLosses += lost; }
      else                       { agg[oid].against++;  agg[oid].againstWins += won;  agg[oid].againstLosses += lost; }
      agg[oid].shared++;
    });
  });
  const rows = Object.values(agg).sort((a, b) =>
    b.together - a.together || b.against - a.against || a.name.localeCompare(b.name, 'it'));
  return { played, rows };
}

// Quante partite ha giocato ogni giocatore (tutte le stagioni).
function appearanceCounts(matches) {
  const counts = {};
  matches.forEach(m => Object.keys(m.stats || {}).forEach(pid => { counts[pid] = (counts[pid] || 0) + 1; }));
  return counts;
}

// ─── TEAM PICKER ──────────────────────────────────────────────────────────────
const IMPACT_RIDGE = 4;          // regolarizzazione: più alta = stime più prudenti, vicine a zero
const PREV_SEASON_WEIGHT = 0.5;  // peso delle partite della stagione precedente
const RATING_BASE = 6;           // voto "neutro" con cui si mostra l'impatto

// Impatto di ogni giocatore sul risultato, in gol di differenza reti a partita.
// È un "plus-minus corretto": per ogni partita la differenza reti è spiegata come
// somma degli impatti di una squadra meno la somma degli impatti dell'altra, e gli
// impatti si stimano tutti insieme (regressione ridge). Così un giocatore non viene
// premiato solo perché gioca spesso con compagni forti, e chi sta in porta non è
// penalizzato come nella media punti. La regolarizzazione tiene vicino a zero chi
// ha poche presenze. Conta la stagione indicata più, a peso ridotto, la precedente
// (season null = tutte le partite a peso pieno).
// Sui dati 2026 prevede la differenza reti delle partite successive con
// correlazione ~0.3, contro ~0 della media punti usata in precedenza.
function impactRatings(matches, season) {
  const weighted = [];
  matches.forEach(m => {
    const w = season == null || m.season === season ? 1 : m.season === season - 1 ? PREV_SEASON_WEIGHT : 0;
    if (w > 0 && m.stats) weighted.push({ m, w });
  });
  const ids = [...new Set(weighted.flatMap(({ m }) => Object.keys(m.stats)))];
  const n = ids.length;
  if (!n) return {};
  const index = {};
  ids.forEach((id, i) => { index[id] = i; });

  // Equazioni normali: (lambda*I + somma w*x*x') * beta = somma w*x*y
  const A = ids.map((_, i) => ids.map((__, j) => (i === j ? IMPACT_RIDGE : 0)));
  const b = new Array(n).fill(0);
  weighted.forEach(({ m, w }) => {
    const { sA, sB } = matchScore(m);
    const y = sA - sB;
    const row = Object.entries(m.stats).map(([pid, ps]) => [index[pid], ps.team === 'A' ? 1 : -1]);
    row.forEach(([i, xi]) => {
      b[i] += w * xi * y;
      row.forEach(([j, xj]) => { A[i][j] += w * xi * xj; });
    });
  });

  const beta = solveLinearSystem(A, b);
  const out = {};
  ids.forEach((id, i) => { out[id] = beta[i]; });
  return out;
}

// Eliminazione di Gauss con pivot parziale. La matrice del ridge è definita
// positiva, quindi il sistema ha sempre soluzione.
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / M[col][col];
      if (!f) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let c = i + 1; c < n; c++) s -= M[i][c] * x[c];
    x[i] = s / M[i][i];
  }
  return x;
}

const PREDICTION_MIN_PRIOR = 10; // partite precedenti necessarie per azzardare un pronostico

// Pagella dei pronostici: per ogni partita, cosa avrebbe previsto l'indice di
// impatto calcolato SOLO sulle partite precedenti, e com'è finita davvero.
//   predicted / actual = differenza reti prevista / reale, dal punto di vista della squadra A
//   hit = true/false se il favorito ha vinto o perso; null se la partita è finita pari
// Le prime `minPrior` partite non hanno pronostico: non c'erano ancora abbastanza dati.
function predictionLog(matches, minPrior) {
  const min = minPrior == null ? PREDICTION_MIN_PRIOR : minPrior;
  const sorted = matches.slice().sort(byDateAsc);
  const log = [];
  for (let i = min; i < sorted.length; i++) {
    const m = sorted[i];
    const ratings = impactRatings(sorted.slice(0, i), m.season);
    let predicted = 0;
    Object.entries(m.stats || {}).forEach(([pid, ps]) => { predicted += (ps.team === 'A' ? 1 : -1) * (ratings[pid] || 0); });
    const { sA, sB } = matchScore(m);
    const actual = sA - sB;
    const hit = actual === 0 || predicted === 0 ? null : (predicted > 0) === (actual > 0);
    log.push({ id: m.id, date: m.date, predicted, actual, hit });
  }
  return log;
}

function predictionSummary(log) {
  const hits = log.filter(x => x.hit === true).length;
  const misses = log.filter(x => x.hit === false).length;
  return { hits, misses, decided: hits + misses, undecided: log.length - hits - misses };
}

// Voto con cui mostrare l'impatto (6 = neutro, come in pagella).
function ratingFromImpact(impact) { return RATING_BASE + impact; }

function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }

// Probabilità che due presenti finiscano nella stessa squadra se le squadre
// fossero fatte a sorte, date le dimensioni delle due squadre (5 contro 5: 44%).
function sameTeamChance(sizeA, sizeB) {
  const n = sizeA + sizeB;
  return n < 2 ? 0 : (sizeA * (sizeA - 1) + sizeB * (sizeB - 1)) / (n * (n - 1));
}

// Storia di ogni coppia di giocatori (tutte le stagioni):
//   together = partite nella stessa squadra
//   shared   = partite in cui erano presenti entrambi
//   surplus  = together meno quante volte sarebbero stati insieme a sorte.
// surplus > 0: giocano insieme più del normale; < 0: meno del normale.
function pairHistory(matches) {
  const pairs = {};
  matches.forEach(m => {
    const entries = Object.entries(m.stats || {});
    const sizeA = entries.filter(([, ps]) => ps.team === 'A').length;
    const chance = sameTeamChance(sizeA, entries.length - sizeA);
    for (let i = 0; i < entries.length; i++)
      for (let j = i + 1; j < entries.length; j++) {
        const k = pairKey(entries[i][0], entries[j][0]);
        const p = pairs[k] || (pairs[k] = { together: 0, shared: 0, surplus: 0 });
        const same = entries[i][1].team === entries[j][1].team;
        p.shared++;
        if (same) p.together++;
        p.surplus += (same ? 1 : 0) - chance;
      }
  });
  return pairs;
}

// Tutte le combinazioni di k elementi da arr.
function combinations(arr, k) {
  const res = [], idx = [], n = arr.length;
  (function rec(start, depth) {
    if (depth === k) { res.push(idx.map(i => arr[i])); return; }
    for (let i = start; i <= n - (k - depth); i++) { idx.push(i); rec(i + 1, depth + 1); idx.pop(); }
  })(0, 0);
  return res;
}

const SPLIT_SPREAD_WEIGHT = 1;    // quanto pesa la distribuzione dei forti rispetto alla somma
const SPLIT_POOL_SHARE = 0.08;    // quota delle divisioni migliori tenuta come alternative
const SPLIT_POOL_MIN = 3, SPLIT_POOL_MAX = 15;

// Le migliori divisioni dei presenti in due squadre, dalla più equilibrata.
// `strength` è la mappa degli impatti (chi manca vale 0, cioè neutro).
// Una divisione è equilibrata se:
//   diff   = differenza tra le somme di forza delle due squadre è piccola, e
//   spread = le squadre si assomigliano giocatore per giocatore: il più forte
//            dell'una contro il più forte dell'altra, il secondo contro il secondo...
// Lo spread impedisce di "pareggiare i conti" mettendo tre forti con due deboli:
// le somme tornerebbero, ma in campo tre forti insieme dominano.
// Ogni candidato riporta anche `rebalance`: la somma dei surplus (vedi pairHistory)
// delle coppie che finirebbero insieme. Più è basso, più la divisione mette insieme
// chi ha giocato insieme meno del normale e separa chi è stato insieme troppo spesso.
// Minimizzarlo equivale a minimizzare gli squilibri al quadrato dopo la partita,
// quindi le coppie più estreme pesano di più.
function balancedSplits(present, strength, pairs) {
  const str = id => strength[id] || 0;
  const surplus = (a, b) => { const p = pairs[pairKey(a, b)]; return p ? p.surplus : 0; };
  const teamSurplus = ids => {
    let sum = 0;
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) sum += surplus(ids[i], ids[j]);
    return sum;
  };
  const byStrengthDesc = (a, b) => str(b) - str(a);

  const n = present.length;
  const kA = Math.ceil(n / 2), kB = n - kA;
  if (kB < 1) return [];
  const cands = [], seen = new Set();
  combinations(present, kA).forEach(combo => {
    const inA = new Set(combo);
    const teamA = combo.slice().sort(byStrengthDesc);
    const teamB = present.filter(id => !inA.has(id)).sort(byStrengthDesc);
    // Con squadre di pari dimensione ogni divisione compare due volte (A/B invertite).
    if (kA === kB) {
      const key = [teamA.slice().sort().join(','), teamB.slice().sort().join(',')].sort().join('||');
      if (seen.has(key)) return;
      seen.add(key);
    }
    const sA = teamA.reduce((s, id) => s + str(id), 0);
    const sB = teamB.reduce((s, id) => s + str(id), 0);
    let spread = 0;
    for (let i = 0; i < kB; i++) spread += Math.abs(str(teamA[i]) - str(teamB[i]));
    const diff = Math.abs(sA - sB);
    cands.push({ teamA, teamB, sA, sB, diff, spread, cost: diff + SPLIT_SPREAD_WEIGHT * spread,
                 rebalance: teamSurplus(teamA) + teamSurplus(teamB) });
  });
  cands.sort((a, b) => a.cost - b.cost);
  const size = Math.min(cands.length, SPLIT_POOL_MAX, Math.max(SPLIT_POOL_MIN, Math.ceil(cands.length * SPLIT_POOL_SHARE)));
  return cands.slice(0, size);
}

// Sceglie `count` proposte dal pool di balancedSplits. Tutte le divisioni del pool
// sono equilibrate per forza: tra queste vengono prima quelle che riequilibrano
// meglio le coppie (rebalance più basso). `offset` scorre la graduatoria, così
// "Altre proposte" mostra le successive e alla fine ricomincia dalle prime.
function pickProposals(pool, count, offset) {
  if (!pool.length) return [];
  const ranked = pool.slice().sort((a, b) => a.rebalance - b.rebalance || a.cost - b.cost);
  const n = Math.min(count, ranked.length);
  const start = ((offset || 0) % ranked.length + ranked.length) % ranked.length;
  return Array.from({ length: n }, (_, i) => ranked[(start + i) % ranked.length]);
}

// Le coppie che meglio spiegano una proposta, per mostrarle a chi legge:
//   reunited = compagni che finora hanno giocato insieme meno del normale
//   split    = avversari che finora hanno giocato insieme più del normale
// Per ciascun gruppo le `limit` più estreme, con almeno `minShared` partite in comune.
function proposalPairNotes(proposal, pairs, limit, minShared) {
  const note = (a, b) => {
    const p = pairs[pairKey(a, b)];
    return p && p.shared >= minShared ? { a, b, together: p.together, shared: p.shared, surplus: p.surplus } : null;
  };
  const mates = [], rivals = [];
  [proposal.teamA, proposal.teamB].forEach(team => {
    for (let i = 0; i < team.length; i++)
      for (let j = i + 1; j < team.length; j++) { const x = note(team[i], team[j]); if (x && x.surplus < 0) mates.push(x); }
  });
  proposal.teamA.forEach(a => proposal.teamB.forEach(b => { const x = note(a, b); if (x && x.surplus > 0) rivals.push(x); }));
  return {
    reunited: mates.sort((x, y) => x.surplus - y.surplus).slice(0, limit),
    split:    rivals.sort((x, y) => y.surplus - x.surplus).slice(0, limit),
  };
}

// Testo delle squadre da incollare in chat.
function teamsShareText(namesA, namesB) {
  return `⚽ Squadre di stasera\n\nSquadra A: ${namesA.join(', ')}\nSquadra B: ${namesB.join(', ')}`;
}

// ─── INSERIMENTO PARTITA ──────────────────────────────────────────────────────
// Risultato dalle azioni: un gol vale per la squadra di chi segna,
// un autogol per la squadra avversaria.
function scoreFromActions(teamA, goals) {
  let sA = 0, sB = 0;
  goals.forEach(g => {
    const scorerInA = teamA.includes(g.scorerId);
    if ((g.type === 'goal') === scorerInA) sA++; else sB++;
  });
  return { sA, sB };
}

// Rende le azioni coerenti con le squadre attuali (serve quando si cambiano le
// squadre dopo aver inserito azioni, o si modifica una partita salvata):
//   - elimina le azioni di chi non è più in nessuna squadra;
//   - toglie l'assist se non è di un compagno di chi ha segnato;
//   - toglie il portiere se non è nella squadra che subisce il gol.
function reconcileActions(teamA, teamB, goals) {
  const teamOf = id => teamA.includes(id) ? 'A' : teamB.includes(id) ? 'B' : null;
  let dropped = 0, adjusted = 0;
  const out = [];
  goals.forEach(g => {
    const scorerTeam = teamOf(g.scorerId);
    if (!scorerTeam) { dropped++; return; }
    const a = { ...g };
    let changed = false;
    const assistOk = a.type === 'goal' && a.assistId !== a.scorerId && teamOf(a.assistId) === scorerTeam;
    if (a.assistId && !assistOk) { delete a.assistId; changed = true; }
    const concedingTeam = a.type === 'owngoal' ? scorerTeam : (scorerTeam === 'A' ? 'B' : 'A');
    if (a.keeperId && teamOf(a.keeperId) !== concedingTeam) { delete a.keeperId; changed = true; }
    if (changed) adjusted++;
    out.push(a);
  });
  return { goals: out, dropped, adjusted };
}

// Stats per giocatore da salvare nella partita, a partire da squadre e azioni.
function buildMatchStats(teamA, teamB, goals) {
  const { sA, sB } = scoreFromActions(teamA, goals);
  const rA = sA > sB ? 'W' : sA < sB ? 'L' : 'D';
  const rB = sB > sA ? 'W' : sB < sA ? 'L' : 'D';
  const stats = {};
  teamA.forEach(pid => { stats[pid] = { goals: 0, assists: 0, ownGoals: 0, conceded: 0, team: 'A', result: rA, teamSize: teamA.length }; });
  teamB.forEach(pid => { stats[pid] = { goals: 0, assists: 0, ownGoals: 0, conceded: 0, team: 'B', result: rB, teamSize: teamB.length }; });
  goals.forEach(g => {
    if (g.type === 'goal') {
      if (stats[g.scorerId]) stats[g.scorerId].goals++;
      if (g.assistId && stats[g.assistId]) stats[g.assistId].assists++;
    } else if (stats[g.scorerId]) {
      stats[g.scorerId].ownGoals++;
    }
    if (g.keeperId && stats[g.keeperId]) stats[g.keeperId].conceded++;
  });
  return stats;
}

// Una partita salvata si può modificare dal wizard solo se ha l'elenco delle
// azioni: quelle importate senza azioni perderebbero gol e assist.
function isMatchEditable(m) { return Array.isArray(m.actions); }

// Squadre e azioni di una partita salvata, pronte per il wizard.
function draftFromMatch(m) {
  const teamA = [], teamB = [];
  Object.entries(m.stats).forEach(([pid, ps]) => (ps.team === 'A' ? teamA : teamB).push(pid));
  return { editId: m.id, date: m.date, season: m.season, teamA, teamB, goals: m.actions.map(a => ({ ...a })) };
}

// ─── GIOCATORI ────────────────────────────────────────────────────────────────
const PLAYER_NAME_MAX = 30;

// Restituisce il messaggio d'errore, o null se il nome va bene.
// I caratteri < > & " sono esclusi perché i nomi finiscono dentro l'HTML.
function playerNameError(name, players, excludeId) {
  const n = (name || '').trim();
  if (!n) return 'Il nome non può essere vuoto.';
  if (n.length > PLAYER_NAME_MAX) return `Il nome può avere al massimo ${PLAYER_NAME_MAX} caratteri.`;
  if (/[<>&"]/.test(n)) return 'Il nome non può contenere i caratteri < > & ".';
  if (players.some(p => p.id !== excludeId && p.name.toLowerCase() === n.toLowerCase())) return 'Esiste già un giocatore con questo nome.';
  return null;
}

// ─── DATE ─────────────────────────────────────────────────────────────────────
// Data di oggi nel fuso locale (toISOString userebbe UTC: dopo mezzanotte sbaglia giorno).
function localDateString(d) {
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isValidDateString(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(s + 'T12:00:00');
  return !isNaN(d) && localDateString(d) === s;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PT, IMPACT_RIDGE, PREV_SEASON_WEIGHT, RATING_BASE, PLAYER_NAME_MAX, STANDING_VALUE,
    matchPoints, matchScore, matchMvp, matchesOfSeason, seasonList, byDateAsc,
    seasonOfDate, currentSeason, matchDateSeasonError,
    calculateStandings, rankChanges, sortStandings, cumulativePoints, FORM_LENGTH,
    HIGHLIGHT_MIN_SHARE_PCT, currentStreak, seasonHighlights, longestWinStreak, seasonRecap, matchRecapText,
    PREDICTION_MIN_PRIOR, predictionLog, predictionSummary,
    playerMatchLog, calcPlayerProfile, calcTeammateStandings, calcPlayFrequency, appearanceCounts,
    impactRatings, solveLinearSystem, ratingFromImpact, pairKey, sameTeamChance, pairHistory, combinations,
    balancedSplits, pickProposals, proposalPairNotes, teamsShareText,
    scoreFromActions, reconcileActions, buildMatchStats, isMatchEditable, draftFromMatch,
    playerNameError, localDateString, isValidDateString,
  };
}
