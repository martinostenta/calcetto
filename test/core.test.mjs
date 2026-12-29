import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import core from '../calcetto-core.js';

const {
  PT, matchPoints, matchScore, matchMvp, seasonList, seasonOfDate, currentSeason, matchDateSeasonError, calculateStandings, rankChanges, sortStandings,
  longestWinStreak, seasonRecap, matchRecapText, predictionLog, predictionSummary,
  cumulativePoints, currentStreak, seasonHighlights, playerMatchLog, calcPlayerProfile, calcTeammateStandings, calcPlayFrequency,
  appearanceCounts, impactRatings, solveLinearSystem, ratingFromImpact, sameTeamChance, pairHistory, combinations,
  balancedSplits, pickProposals, proposalPairNotes, teamsShareText,
  scoreFromActions, reconcileActions, buildMatchStats, isMatchEditable, draftFromMatch,
  playerNameError, localDateString, isValidDateString,
} = core;

// Dati reali del repo, per i test sugli invarianti.
const real = JSON.parse(readFileSync(new URL('../calcetto_data.json', import.meta.url), 'utf-8'));

// ─── Fixture ──────────────────────────────────────────────────────────────────
const players = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, name: id.toUpperCase() }));

const stat = (team, result, teamSize, extra = {}) =>
  ({ goals: 0, assists: 0, conceded: 0, ownGoals: 0, team, result, teamSize, ...extra });

// Partita 1 (2026): A (a,b) batte B (c,d) 2-1.
const m1 = {
  id: 'm1', date: '2026-01-10', season: 2026,
  stats: {
    a: stat('A', 'W', 2, { goals: 2 }),
    b: stat('A', 'W', 2, { assists: 1, conceded: 1 }),
    c: stat('B', 'L', 2, { goals: 1 }),
    d: stat('B', 'L', 2, { conceded: 2 }),
  },
  actions: [
    { id: 'x1', type: 'goal', scorerId: 'a', assistId: 'b', keeperId: 'd' },
    { id: 'x2', type: 'goal', scorerId: 'c', keeperId: 'b' },
    { id: 'x3', type: 'goal', scorerId: 'a', keeperId: 'd' },
  ],
};
// Partita 2 (2026): A (a,c) pareggia con B (b,d) 1-1, con un autogol di d.
const m2 = {
  id: 'm2', date: '2026-01-17', season: 2026,
  stats: {
    a: stat('A', 'D', 2, { conceded: 1 }),
    c: stat('A', 'D', 2),
    b: stat('B', 'D', 2, { goals: 1 }),
    d: stat('B', 'D', 2, { ownGoals: 1, conceded: 1 }),
  },
  actions: [
    { id: 'y1', type: 'goal', scorerId: 'b', keeperId: 'a' },
    { id: 'y2', type: 'owngoal', scorerId: 'd', keeperId: 'd' },
  ],
};
// Partita 3 (2025): stagione precedente, senza azioni (importata).
const m3 = {
  id: 'm3', date: '2025-12-01', season: 2025,
  stats: { a: stat('A', 'L', 1), e: stat('B', 'W', 1, { goals: 3 }) },
};
const matches = [m1, m2, m3];

// ─── Punteggio ────────────────────────────────────────────────────────────────
test('matchPoints: presenza, gol, assist, subiti, autogol e bonus diviso per la squadra', () => {
  assert.equal(matchPoints(stat('A', 'W', 5, { goals: 2, assists: 1, conceded: 3, ownGoals: 1 })),
    PT.PRESENCE + 2 * PT.GOAL + PT.ASSIST - 3 - 3 + PT.WIN / 5);
  assert.equal(matchPoints(stat('A', 'D', 4)), PT.PRESENCE + PT.DRAW / 4); // 17.5, non intero
  assert.equal(matchPoints(stat('A', 'L', 5)), PT.PRESENCE);
});

test('matchPoints: teamSize mancante o zero non produce Infinity', () => {
  assert.ok(Number.isFinite(matchPoints(stat('A', 'W', 0))));
});

test('matchScore: gli autogol contano per la squadra avversaria', () => {
  assert.deepEqual(matchScore(m1), { sA: 2, sB: 1 });
  assert.deepEqual(matchScore(m2), { sA: 1, sB: 1 });
});

test('matchMvp: restituisce tutti i pari merito', () => {
  assert.deepEqual(matchMvp(m1).mvpIds, ['a']);
  const tie = { stats: { a: stat('A', 'D', 1), b: stat('B', 'D', 1) } };
  assert.deepEqual(matchMvp(tie).mvpIds.sort(), ['a', 'b']);
});

// ─── Classifica e stagioni ────────────────────────────────────────────────────
test('seasonList: stagioni presenti più quella corrente, dalla più recente', () => {
  assert.deepEqual(seasonList(matches, 2027), [2027, 2026, 2025]);
  assert.deepEqual(seasonList([], 2026), [2026]);
});

test('seasonOfDate e currentSeason: la stagione segue la data, senza interruttori', () => {
  assert.equal(seasonOfDate('2026-12-29'), 2026);
  assert.equal(seasonOfDate('2027-01-05'), 2027);
  assert.equal(currentSeason(matches, 2030), 2026);                       // conta l'ultima stagione con partite
  assert.equal(currentSeason([...matches, { season: 2027 }], 2026), 2027); // la prima partita apre la nuova
  assert.equal(currentSeason([], 2026), 2026);
});

test('matchDateSeasonError: ammette le stagioni note e la successiva', () => {
  ['2025-06-01', '2026-06-01', '2027-01-05'].forEach(d => assert.equal(matchDateSeasonError(d, matches, 2026), null));
  assert.match(matchDateSeasonError('2072-01-05', matches, 2026), /2072/);
  assert.match(matchDateSeasonError('2024-12-31', matches, 2026), /2025 al 2027/);
  assert.equal(matchDateSeasonError('2026-06-01', [], 2026), null);
});

test('dati reali: la stagione di ogni partita coincide con l\'anno della data', () => {
  real.matches.forEach(m => assert.equal(m.season, seasonOfDate(m.date), m.id));
  assert.equal(real.season, currentSeason(real.matches, real.season));
});

test('passaggio al 2027 sui dati reali: 2026 intatto, 2027 da zero, profilo cumulato', () => {
  const before = calculateStandings(real.players, real.matches, 2026);
  const next = [...real.matches, { ...real.matches[real.matches.length - 1], id: 'nuova', date: '2027-01-05', season: 2027 }];
  assert.deepEqual(calculateStandings(real.players, next, 2026), before);
  const fresh = calculateStandings(real.players, next, 2027);
  assert.ok(fresh.length > 0 && fresh.every(r => r.played === 1));
  const pid = fresh[0].id;
  assert.equal(playerMatchLog(pid, next).length, playerMatchLog(pid, real.matches).length + 1);
  assert.ok(Object.keys(impactRatings(next, 2027)).length >= before.length); // il Team picker riparte dal 2026
});

test('calculateStandings: filtra per stagione e ordina per punti', () => {
  const rows = calculateStandings(players, matches, 2026);
  assert.deepEqual(rows.map(r => r.id), ['a', 'b', 'c', 'd']); // e ha giocato solo nel 2025
  const a = rows[0];
  assert.equal(a.played, 2);
  assert.equal(a.points, matchPoints(m1.stats.a) + matchPoints(m2.stats.a));
  assert.deepEqual([a.wins, a.draws, a.losses, a.goals, a.conceded], [1, 1, 0, 2, 1]);
});

test('calculateStandings: stagione null significa tutte, i giocatori rimossi sono ignorati', () => {
  assert.equal(calculateStandings(players, matches, null).find(r => r.id === 'a').played, 3);
  const withoutE = players.filter(p => p.id !== 'e');
  assert.equal(calculateStandings(withoutE, matches, null).some(r => r.id === 'e'), false);
});

test('sortStandings: ordina per colonna nei due versi senza toccare l\'originale', () => {
  const rows = calculateStandings(players, matches, 2026);
  const before = rows.map(r => r.id);
  assert.equal(sortStandings(rows, 'goals', -1)[0].id, 'a');
  assert.equal(sortStandings(rows, 'conceded', -1)[0].id, 'd');
  assert.deepEqual(sortStandings(rows, 'name', 1).map(r => r.name), ['A', 'B', 'C', 'D']);
  assert.deepEqual(sortStandings(rows, 'name', -1).map(r => r.name), ['D', 'C', 'B', 'A']);
  assert.deepEqual(sortStandings(rows, 'colonna-inesistente', -1).map(r => r.id), before);
  assert.deepEqual(rows.map(r => r.id), before);
});

test('cumulativePoints: arrotonda la somma, non i singoli addendi', () => {
  // Due pareggi 4 contro 4 valgono 17.5 l'uno: totale 35, non 18 + 18 = 36.
  const draw = id => ({ id, date: '2026-01-0' + id, season: 2026, stats: { a: stat('A', 'D', 4) } });
  assert.deepEqual(cumulativePoints([draw(1), draw(2)], 'a'), [18, 35]);
  assert.equal(Math.round(calculateStandings(players, [draw(1), draw(2)], 2026)[0].points), 35);
});

test('cumulativePoints: chi salta una partita resta fermo', () => {
  const sorted = [m3, m1, m2];
  assert.deepEqual(cumulativePoints(sorted, 'e'), [85, 85, 85].map(() => Math.round(matchPoints(m3.stats.e))));
});

// ─── Storico ──────────────────────────────────────────────────────────────────
test('currentStreak: serie in corso dalla partita più recente', () => {
  assert.equal(currentStreak(['W', 'W', 'L', 'W']), 2);
  assert.equal(currentStreak(['L', 'L', 'L']), -3);
  assert.equal(currentStreak(['D', 'W', 'W']), 0);
  assert.equal(currentStreak(['W', 'D', 'W']), 1);
  assert.equal(currentStreak([]), 0);
});

// Stagione di 10 partite: soglia 20% = 2 presenze.
//   fisso: gioca sempre, segna 1 gol a partita, perde le ultime 3
//   ospite: una sola presenza (sotto soglia) con 9 gol e una vittoria
//   raro: due presenze (esattamente in soglia), le ultime due, entrambe vinte
function highlightSeason() {
  const ms = [];
  for (let i = 1; i <= 10; i++) {
    const lost = i >= 8;
    const stats = {
      fisso: stat('A', lost ? 'L' : 'W', 1, { goals: 1, conceded: 1 }),
      muro:  stat('B', lost ? 'W' : 'L', 1, { conceded: i === 1 ? 1 : 0 }),
    };
    if (i === 5) stats.ospite = stat('A', 'W', 2, { goals: 9, assists: 5 });
    if (i >= 9) stats.raro = stat('B', 'W', 2, { assists: 1 });
    ms.push({ id: 'h' + i, date: `2026-03-${String(i).padStart(2, '0')}`, season: 2026, stats });
  }
  return ms;
}
const highlightPlayers = ['fisso', 'muro', 'ospite', 'raro'].map(id => ({ id, name: id }));

test('seasonHighlights: soglia del 20% arrotondata per eccesso', () => {
  const ms = highlightSeason();
  assert.equal(seasonHighlights(highlightPlayers, ms).minPlayed, 2);              // 20% di 10
  assert.equal(seasonHighlights(highlightPlayers, ms.slice(0, 9)).minPlayed, 2);  // 20% di 9 = 1.8
  assert.equal(seasonHighlights(highlightPlayers, ms.slice(0, 5)).minPlayed, 1);
  assert.equal(seasonHighlights(highlightPlayers, ms.slice(0, 6)).minPlayed, 2);  // 20% di 6 = 1.2
  assert.equal(seasonHighlights(highlightPlayers, []).minPlayed, 1);
  assert.equal(seasonHighlights(highlightPlayers, ms, 50).minPlayed, 5);
  assert.equal(seasonHighlights(real.players, real.matches.slice(0, 41)).minPlayed, 9); // 20% di 41 = 8.2
});

test('seasonHighlights: chi è sotto soglia non entra in nessuna classifica', () => {
  const hl = seasonHighlights(highlightPlayers, highlightSeason());
  assert.equal(hl.total, 10);
  assert.equal(hl.eligibleCount, 3);
  // ospite ha 9 gol in una partita, ma una sola presenza: il capocannoniere è fisso con 10
  assert.equal(hl.byGoals[0].id, 'fisso');
  assert.equal(hl.byGoals[0].goals, 10);
  [hl.byGoals, hl.byAssists, hl.byMvp, hl.hot, hl.cold].forEach(list => assert.equal(list.some(p => p.id === 'ospite'), false));
  // raro è esattamente in soglia (2 su 10) e quindi conta
  assert.equal(hl.byAssists[0].id, 'raro');
});

test('seasonHighlights: MVP, serie e partita con più gol', () => {
  const hl = seasonHighlights(highlightPlayers, highlightSeason());
  assert.equal('byKeeper' in hl, false); // il miglior portiere non è misurabile: si ruota in porta
  // fisso è MVP nelle 6 partite vinte senza ospite, muro nelle ultime 3 (vince da solo: bonus intero,
  // mentre raro lo divide per due). Nella partita 5 l'MVP è ospite, che è sotto soglia e non compare.
  assert.deepEqual(hl.byMvp.map(p => [p.id, p.mvps]), [['fisso', 6], ['muro', 3]]);
  assert.deepEqual(hl.hot.map(p => [p.id, p.streak]), [['muro', 3], ['raro', 2]]);
  assert.deepEqual(hl.cold.map(p => [p.id, p.streak]), [['fisso', -3]]);
  assert.equal(hl.wildest.match.id, 'h5');
  assert.equal(hl.wildest.goals, 10);
});

test('seasonHighlights: abbassando la soglia a zero rientrano tutti', () => {
  const hl = seasonHighlights(highlightPlayers, highlightSeason(), 0);
  assert.equal(hl.eligibleCount, 4);
  assert.equal(hl.byGoals[0].id, 'fisso'); // 10 contro i 9 dell'ospite
  assert.equal(hl.byAssists[0].id, 'ospite');
});

test('seasonHighlights: la partita con più gol conta anche gli autogol', () => {
  const hl = seasonHighlights(players, [m1, m2]);
  assert.equal(hl.wildest.match.id, 'm1');
  assert.deepEqual([hl.wildest.sA, hl.wildest.sB, hl.wildest.goals], [2, 1, 3]);
  assert.equal(seasonHighlights(players, []).wildest, null);
});

test('calculateStandings: forma (ultime 5, in ordine di data) e numero di MVP', () => {
  const game = (n, result, goals) => ({ id: 'f' + n, date: `2026-02-${String(n).padStart(2, '0')}`, season: 2026,
    stats: { a: stat('A', result, 1, { goals }), b: stat('B', result === 'W' ? 'L' : result === 'L' ? 'W' : 'D', 1) } });
  const ms = [game(1, 'W', 1), game(2, 'L', 0), game(3, 'D', 0), game(4, 'W', 2), game(5, 'W', 1), game(6, 'L', 0), game(7, 'W', 3)];
  const shuffled = [ms[4], ms[0], ms[6], ms[2], ms[1], ms[5], ms[3]]; // l'ordine nel file non conta
  const rows = calculateStandings(players, shuffled, 2026);
  const a = rows.find(r => r.id === 'a'), b = rows.find(r => r.id === 'b');
  assert.deepEqual(a.form, ['D', 'W', 'W', 'L', 'W']);
  assert.deepEqual(b.form, ['D', 'L', 'L', 'W', 'L']);
  assert.equal(a.mvps, 5);                       // le quattro vinte più il pareggio
  assert.equal(b.mvps, 3);                       // le due vinte da b più il pareggio
  assert.equal(a.mvps + b.mvps, 7 + 1);          // nel pareggio sono MVP entrambi
  assert.equal(sortStandings(rows, 'mvps', -1)[0].id, 'a');
});

test('rankChanges: posizioni guadagnate o perse con l\'ultima partita', () => {
  // Prima dell'ultima partita: a 1°, b 2°, c 3°. Nell'ultima c vince largo e scavalca tutti; d debutta.
  const ms = [
    { id: 'r1', date: '2026-04-01', season: 2026, stats: { a: stat('A', 'W', 1, { goals: 3 }), b: stat('B', 'L', 1, { goals: 1 }) } },
    { id: 'r2', date: '2026-04-08', season: 2026, stats: { c: stat('A', 'D', 1), b: stat('B', 'D', 1) } },
    { id: 'r3', date: '2026-04-15', season: 2026, stats: { c: stat('A', 'W', 1, { goals: 9 }), d: stat('B', 'L', 1) } },
  ];
  assert.deepEqual(calculateStandings(players, ms.slice(0, 2), 2026).map(r => r.id), ['a', 'b', 'c']);
  assert.deepEqual(calculateStandings(players, ms, 2026).map(r => r.id), ['c', 'a', 'b', 'd']);
  assert.deepEqual(rankChanges(players, ms, 2026), { c: 2, a: -1, b: -1 }); // d è nuovo: nessuna variazione
  assert.deepEqual(rankChanges(players, ms.slice(0, 1), 2026), {});          // una sola partita
  assert.deepEqual(rankChanges(players, ms, 2025), {});                      // stagione senza partite
});

test('longestWinStreak', () => {
  assert.equal(longestWinStreak(['W', 'W', 'L', 'W', 'W', 'W', 'D']), 3);
  assert.equal(longestWinStreak(['L', 'D']), 0);
  assert.equal(longestWinStreak([]), 0);
});

test('seasonRecap: totali, podio e premi', () => {
  const ms = highlightSeason();
  const recap = seasonRecap(highlightPlayers, ms);
  assert.equal(recap.matches, 10);
  assert.equal(recap.players, 4);
  assert.equal(recap.goals, 10 + 9);                 // 1 a partita di fisso più i 9 dell'ospite
  assert.equal(recap.podium.length, 3);
  assert.equal(recap.podium[0].id, 'fisso');
  assert.equal(recap.topScorer.id, 'fisso');         // l'ospite ne ha 9 ma è sotto soglia
  assert.equal(recap.topAssist.id, 'raro');
  assert.equal(recap.topMvp.id, 'fisso');
  assert.equal(recap.mostPresent.played, 10);
  assert.deepEqual(recap.longestWinStreak, { name: 'fisso', length: 7 });
  assert.deepEqual([recap.bestGame.id, recap.bestGame.goals, recap.bestGame.date], ['ospite', 9, '2026-03-05']); // il record vale per chiunque
  assert.equal(recap.wildest.match.id, 'h5');
  assert.equal(recap.pairMin, 3);
  assert.equal(recap.bestPair, null);                // nessuna coppia ha giocato insieme almeno 3 volte
});

test('seasonRecap: coppia più vincente tra chi ha giocato abbastanza insieme', () => {
  const duo = (n, teamA, teamB, aWins) => {
    const stats = {};
    teamA.forEach(p => { stats[p] = stat('A', aWins ? 'W' : 'L', teamA.length, { goals: aWins ? 1 : 0 }); });
    teamB.forEach(p => { stats[p] = stat('B', aWins ? 'L' : 'W', teamB.length, { goals: aWins ? 0 : 1 }); });
    return { id: 'd' + n, date: `2026-05-${String(n).padStart(2, '0')}`, season: 2026, stats };
  };
  // a+b insieme 4 volte, 3 vinte; c+d insieme 4 volte, 1 vinta; a+c una volta sola (vinta): non conta.
  const ms = [duo(1, ['a', 'b'], ['c', 'd'], true), duo(2, ['a', 'b'], ['c', 'd'], true), duo(3, ['a', 'b'], ['c', 'd'], true),
              duo(4, ['a', 'b'], ['c', 'd'], false), duo(5, ['a', 'c'], ['b', 'd'], true)];
  const recap = seasonRecap(players, ms);
  assert.deepEqual(recap.bestPair, { names: ['A', 'B'], together: 4, wins: 3 });
});

test('seasonRecap: stagione vuota', () => {
  const recap = seasonRecap(players, []);
  assert.equal(recap.matches, 0);
  assert.deepEqual(recap.podium, []);
  ['topScorer', 'topAssist', 'topMvp', 'bestAverage', 'mostPresent', 'bestPair', 'longestWinStreak', 'bestGame', 'wildest']
    .forEach(key => assert.equal(recap[key], null, key));
});

test('matchRecapText: risultato, marcatori, MVP, autogol e classifica', () => {
  const text = matchRecapText(m2, players, '17 gennaio 2026', [{ name: 'A', points: 61.4 }, { name: 'B', points: 40 }]);
  assert.equal(text, [
    '⚽ Calcetto 17 gennaio 2026',
    'Squadra A 1 - 1 Squadra B',
    '',
    'Squadra A: A, C',
    'Squadra B: B (1), D',
    'MVP: B',
    'Autogol: D',
    '',
    'Classifica: 1. A 61 · 2. B 40',
  ].join('\n'));
  const noExtras = matchRecapText(m1, players, '10 gennaio 2026', []);
  assert.equal(noExtras.includes('Autogol'), false);
  assert.equal(noExtras.includes('Classifica'), false);
  assert.ok(noExtras.includes('Squadra A: A (2), B'));
});

// ─── Pronostici ───────────────────────────────────────────────────────────────
// "forte" vince sempre 2-0 contro "debole", con comparse diverse ogni volta.
const predGame = (n, teamA, teamB, gd) => {
  const stats = {};
  teamA.forEach((p, i) => { stats[p] = stat('A', gd > 0 ? 'W' : gd < 0 ? 'L' : 'D', teamA.length, { goals: i === 0 && gd > 0 ? gd : 0 }); });
  teamB.forEach((p, i) => { stats[p] = stat('B', gd < 0 ? 'W' : gd > 0 ? 'L' : 'D', teamB.length, { goals: i === 0 && gd < 0 ? -gd : 0 }); });
  return { id: 'q' + n, date: `2026-06-${String(n).padStart(2, '0')}`, season: 2026, stats };
};
const predHistory = [1, 2, 3, 4].map(n => predGame(n, ['forte'], ['debole'], 2));

test('predictionLog: usa solo le partite precedenti', () => {
  // 5ª partita: forte in squadra B, quindi il pronostico è negativo (favorita la B).
  const win  = predictionLog([...predHistory, predGame(5, ['debole'], ['forte'], -3)], 4);
  const lose = predictionLog([...predHistory, predGame(5, ['debole'], ['forte'], 3)], 4);
  assert.equal(win.length, 1);
  assert.ok(win[0].predicted < 0);
  assert.equal(win[0].predicted, lose[0].predicted); // il risultato della partita non influenza il suo pronostico
  assert.deepEqual([win[0].actual, win[0].hit], [-3, true]);
  assert.deepEqual([lose[0].actual, lose[0].hit], [3, false]);
});

test('predictionLog: pareggi e partite senza dati non sono né azzeccate né sbagliate', () => {
  const draw = predictionLog([...predHistory, predGame(5, ['forte'], ['debole'], 0)], 4);
  assert.equal(draw[0].hit, null);
  const unknown = predictionLog([...predHistory, predGame(5, ['nuovo1'], ['nuovo2'], 1)], 4);
  assert.equal(unknown[0].predicted, 0);
  assert.equal(unknown[0].hit, null);
  assert.deepEqual(predictionLog(predHistory, 10), []); // troppo poche partite
});

test('predictionSummary e pagella sui dati reali', () => {
  assert.deepEqual(predictionSummary([{ hit: true }, { hit: true }, { hit: false }, { hit: null }]), { hits: 2, misses: 1, decided: 3, undecided: 1 });
  const log = predictionLog(real.matches);
  assert.equal(log.length, real.matches.length - 10);
  const sum = predictionSummary(log);
  assert.equal(sum.decided + sum.undecided, log.length);
  log.forEach(x => assert.ok(Number.isFinite(x.predicted)));
});

// ─── Profili ──────────────────────────────────────────────────────────────────
test('playerMatchLog: una riga per partita in ordine di data', () => {
  const log = playerMatchLog('a', matches);
  assert.deepEqual(log.map(r => r.date), ['2025-12-01', '2026-01-10', '2026-01-17']);
  assert.equal(log[1].points, matchPoints(m1.stats.a));
  assert.deepEqual(log.map(r => r.mvp), [false, true, false]);
});

test('calcPlayFrequency: insieme, contro e presenze comuni', () => {
  const { played, rows } = calcPlayFrequency('a', matches, players);
  assert.equal(played, 3);
  const by = Object.fromEntries(rows.map(r => [r.id, r]));
  assert.deepEqual([by.b.together, by.b.against, by.b.shared], [1, 1, 2]);
  // a vince m1 (con b), pareggia m2 (contro b), perde m3 (contro e)
  assert.deepEqual([by.b.togetherWins, by.b.againstWins], [1, 0]);
  assert.deepEqual([by.c.togetherWins, by.c.againstWins], [0, 1]);
  assert.deepEqual([by.e.togetherWins, by.e.againstWins], [0, 0]);
  assert.deepEqual([by.b.togetherLosses, by.b.againstLosses], [0, 0]); // con b: una vinta insieme, un pareggio contro
  assert.deepEqual([by.e.togetherLosses, by.e.againstLosses], [0, 1]); // contro e: una sconfitta
  rows.forEach(r => {
    assert.ok(r.togetherWins + r.togetherLosses <= r.together);
    assert.ok(r.againstWins + r.againstLosses <= r.against);
  });
  assert.deepEqual([by.c.together, by.c.against, by.c.shared], [1, 1, 2]);
  assert.deepEqual([by.d.together, by.d.against, by.d.shared], [0, 2, 2]);
  assert.deepEqual([by.e.together, by.e.against, by.e.shared], [0, 1, 1]);
  rows.forEach(r => assert.equal(r.shared, r.together + r.against));
  assert.deepEqual(rows.map(r => r.id), ['b', 'c', 'd', 'e']); // insieme, poi contro, poi nome
});

test('calcPlayFrequency: giocatore senza partite', () => {
  assert.deepEqual(calcPlayFrequency('zzz', matches, players), { played: 0, rows: [] });
});

test('calcTeammateStandings: solo le partite nella stessa squadra', () => {
  const mates = calcTeammateStandings('a', matches, players);
  assert.deepEqual(mates.map(r => r.id).sort(), ['b', 'c']);
  const b = mates.find(r => r.id === 'b');
  assert.equal(b.played, 1);
  assert.equal(b.points, matchPoints(m1.stats.b));
});

test('calcPlayerProfile: relazioni dalle azioni e dai risultati', () => {
  const prof = calcPlayerProfile('a', matches, players);
  assert.deepEqual(prof.keeperBeaten, [{ id: 'd', name: 'D', count: 2 }]);
  assert.deepEqual(prof.killer, [{ id: 'b', name: 'B', count: 1 }]);
  assert.deepEqual(prof.assistFrom, [{ id: 'b', name: 'B', count: 1 }]);
  assert.deepEqual(prof.combo, [{ id: 'b', name: 'B', count: 1 }]);
  assert.deepEqual(prof.poli, [{ id: 'e', name: 'E', count: 1 }]);
  assert.equal(prof.assistedTo, null);
});

test('appearanceCounts: presenze totali per giocatore', () => {
  assert.deepEqual(appearanceCounts(matches), { a: 3, b: 2, c: 2, d: 2, e: 1 });
});

// ─── Team picker ──────────────────────────────────────────────────────────────
test('solveLinearSystem: risolve un sistema che richiede il pivot', () => {
  const x = solveLinearSystem([[0, 2], [3, 1]], [4, 5]);
  assert.ok(Math.abs(x[0] - 1) < 1e-12 && Math.abs(x[1] - 2) < 1e-12);
});

// Partita finta: la squadra A batte la B con lo scarto indicato.
const impactMatch = (id, teamA, teamB, gd, season = 2026) => {
  const stats = {};
  teamA.forEach((p, i) => { stats[p] = stat('A', gd > 0 ? 'W' : gd < 0 ? 'L' : 'D', teamA.length, { goals: i === 0 && gd > 0 ? gd : 0 }); });
  teamB.forEach((p, i) => { stats[p] = stat('B', gd < 0 ? 'W' : gd > 0 ? 'L' : 'D', teamB.length, { goals: i === 0 && gd < 0 ? -gd : 0 }); });
  return { id, date: '2026-01-01', season, stats };
};

test('impactRatings: chi fa vincere le proprie squadre ha impatto più alto', () => {
  // "s" vince sempre, con compagni e avversari che ruotano.
  const ms = [
    impactMatch('i1', ['s', 'x'], ['y', 'z'], 3),
    impactMatch('i2', ['s', 'y'], ['x', 'z'], 3),
    impactMatch('i3', ['z', 's'], ['x', 'y'], 3),
    impactMatch('i4', ['x', 'y'], ['s', 'z'], -3),
  ];
  const r = impactRatings(ms, 2026);
  assert.ok(r.s > 0);
  ['x', 'y', 'z'].forEach(p => assert.ok(r.s > r[p] + 0.5));
});

test('impactRatings: non premia chi gioca solo accanto al più forte', () => {
  // "gregario" gioca sempre con "stella" e vince; quando la stella gioca senza di lui vince lo stesso.
  const ms = [
    impactMatch('g1', ['stella', 'gregario'], ['u', 'v'], 2),
    impactMatch('g2', ['stella', 'gregario'], ['v', 'w'], 2),
    impactMatch('g3', ['stella', 'u'], ['gregario', 'w'], 2),
    impactMatch('g4', ['stella', 'v'], ['gregario', 'u'], 2),
  ];
  const r = impactRatings(ms, 2026);
  assert.ok(r.stella > r.gregario + 0.3);
});

test('impactRatings: con poche presenze la stima resta vicina a zero', () => {
  const one = impactRatings([impactMatch('o1', ['a'], ['b'], 10)], 2026);
  assert.ok(one.a > 0 && one.a < 3);          // dieci gol di scarto, ma una sola partita
  assert.ok(Math.abs(one.a + one.b) < 1e-9);  // simmetrico
  const many = impactRatings(Array.from({ length: 20 }, (_, i) => impactMatch('o' + i, ['a'], ['b'], 10)), 2026);
  assert.ok(many.a > one.a);
});

test('impactRatings: la stagione precedente conta la metà, quelle più vecchie zero', () => {
  const cur  = impactRatings([impactMatch('s1', ['a'], ['b'], 4, 2026)], 2026);
  const prev = impactRatings([impactMatch('s1', ['a'], ['b'], 4, 2025)], 2026);
  const old  = impactRatings([impactMatch('s1', ['a'], ['b'], 4, 2024)], 2026);
  assert.ok(cur.a > prev.a && prev.a > 0);
  assert.deepEqual(old, {});
  assert.deepEqual(impactRatings([], 2026), {});
  // season null: tutte le partite a peso pieno
  assert.equal(impactRatings([impactMatch('s1', ['a'], ['b'], 4, 2019)], null).a, cur.a);
});

test('impactRatings: a inizio stagione nuova i valori vengono dall\'anno prima', () => {
  const r = impactRatings([m1, m2], 2027);
  assert.ok(r.a > r.d);
  assert.equal(ratingFromImpact(0), 6);
});

test('sameTeamChance: probabilità di finire insieme a sorte', () => {
  assert.ok(Math.abs(sameTeamChance(5, 5) - 4 / 9) < 1e-12);
  assert.ok(Math.abs(sameTeamChance(2, 2) - 1 / 3) < 1e-12);
  assert.ok(Math.abs(sameTeamChance(6, 5) - 25 / 55) < 1e-12);
  assert.equal(sameTeamChance(1, 1), 0);
  assert.equal(sameTeamChance(1, 0), 0);
});

test('pairHistory: insieme, presenze comuni e scarto rispetto al caso', () => {
  const pairs = pairHistory([m1, m2]); // due partite 2 contro 2: a sorte si sta insieme 1 volta su 3
  assert.deepEqual([pairs['a|b'].together, pairs['a|b'].shared], [1, 2]);
  assert.deepEqual([pairs['a|d'].together, pairs['a|d'].shared], [0, 2]);
  assert.ok(Math.abs(pairs['a|b'].surplus - (1 - 2 / 3)) < 1e-12);
  assert.ok(Math.abs(pairs['a|d'].surplus - (0 - 2 / 3)) < 1e-12);
  assert.equal(pairs['a|e'], undefined); // mai nella stessa partita
  assert.deepEqual(pairHistory([]), {});
});

test('pairHistory: sui dati reali i surplus di una partita si compensano', () => {
  // In ogni partita la somma dei surplus di tutte le coppie è zero per costruzione.
  const total = Object.values(pairHistory(real.matches)).reduce((s, p) => s + p.surplus, 0);
  assert.ok(Math.abs(total) < 1e-6);
});

test('combinations: numero e contenuto', () => {
  assert.equal(combinations([1, 2, 3, 4, 5], 2).length, 10);
  assert.deepEqual(combinations([1, 2, 3], 3), [[1, 2, 3]]);
});

test('balancedSplits: squadre complete, senza doppioni speculari, dalla più equilibrata', () => {
  const present = ['a', 'b', 'c', 'd'];
  const pool = balancedSplits(present, { a: 1, b: 0.2, c: -0.2, d: -1 }, {});
  assert.equal(pool.length, 3); // 4 giocatori: tre divisioni possibili
  const keys = new Set();
  pool.forEach(c => {
    assert.deepEqual([...c.teamA, ...c.teamB].sort(), present);
    const key = [c.teamA.slice().sort().join(','), c.teamB.slice().sort().join(',')].sort().join('|');
    assert.equal(keys.has(key), false);
    keys.add(key);
  });
  for (let i = 1; i < pool.length; i++) assert.ok(pool[i - 1].cost <= pool[i].cost);
  assert.deepEqual([pool[0].teamA.slice().sort(), pool[0].teamB.slice().sort()].sort(), [['a', 'd'], ['b', 'c']]);
});

test('balancedSplits: non mette insieme i più forti anche se le somme tornano', () => {
  // Tre forti e sette normali: "tre forti + due molto deboli" pareggia le somme,
  // ma la divisione migliore deve separare i forti.
  const strength = { f1: 1.4, f2: 1.3, f3: 1.1, n1: 0.3, n2: 0.2, n3: 0.1, n4: 0, n5: -0.2, d1: -1.9, d2: -2.3 };
  const pool = balancedSplits(Object.keys(strength), strength, {});
  const together = c => [c.teamA, c.teamB].some(t => ['f1', 'f2', 'f3'].every(p => t.includes(p)));
  assert.equal(pool.some(together), false);
  // Con il solo criterio della somma, invece, quella divisione sarebbe perfetta:
  const sum = ids => ids.reduce((s, id) => s + strength[id], 0);
  assert.ok(Math.abs(sum(['f1', 'f2', 'f3', 'd1', 'd2']) - sum(['n1', 'n2', 'n3', 'n4', 'n5'])) < 0.9);
});

test('balancedSplits: numero dispari, la squadra A ha un giocatore in più', () => {
  const pool = balancedSplits(['a', 'b', 'c'], {}, {});
  assert.ok(pool.length >= 1);
  pool.forEach(c => { assert.equal(c.teamA.length, 2); assert.equal(c.teamB.length, 1); });
  assert.deepEqual(balancedSplits(['a'], {}, {}), []);
});

test('balancedSplits: rebalance somma i surplus delle coppie messe insieme', () => {
  const pairs = { 'a|b': { together: 9, shared: 10, surplus: 5 }, 'c|d': { together: 3, shared: 4, surplus: 1 }, 'a|c': { together: 0, shared: 9, surplus: -4 } };
  const pool = balancedSplits(['a', 'b', 'c', 'd'], {}, pairs);
  const find = (x, y) => pool.find(c => [c.teamA, c.teamB].some(t => t.includes(x) && t.includes(y)));
  assert.equal(find('a', 'b').rebalance, 6);   // a+b e c+d: le coppie già viste troppo
  assert.equal(find('a', 'c').rebalance, -4);  // a+c e b+d: la coppia vista troppo poco
  assert.equal(find('a', 'd').rebalance, 0);
});

test('pickProposals: tra le divisioni equilibrate vengono prima quelle che riequilibrano le coppie', () => {
  const pool = [
    { id: 'piu-equilibrata', cost: 1, rebalance: 3 }, { id: 'p2', cost: 2, rebalance: -5 },
    { id: 'p3', cost: 3, rebalance: 0 }, { id: 'p4', cost: 4, rebalance: -5 },
  ];
  assert.deepEqual(pickProposals(pool, 3, 0).map(c => c.id), ['p2', 'p4', 'p3']); // a pari riequilibrio vince il costo
  assert.deepEqual(pool.map(c => c.id), ['piu-equilibrata', 'p2', 'p3', 'p4']);   // il pool non viene riordinato
  assert.deepEqual(pickProposals([], 3, 0), []);
  assert.equal(pickProposals(pool.slice(0, 2), 3, 0).length, 2);
});

test('pickProposals: offset scorre la graduatoria e ricomincia dall\'inizio', () => {
  const pool = [1, 2, 3, 4, 5].map(n => ({ id: 'p' + n, cost: n, rebalance: n }));
  assert.deepEqual(pickProposals(pool, 3, 3).map(c => c.id), ['p4', 'p5', 'p1']);
  assert.deepEqual(pickProposals(pool, 3, 5).map(c => c.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(pickProposals(pool, 3, undefined).map(c => c.id), ['p1', 'p2', 'p3']);
});

test('proposalPairNotes: le coppie più estreme riunite e divise', () => {
  const pairs = {
    'a|b': { together: 1, shared: 10, surplus: -3.4 }, // insieme di rado, ora compagni
    'c|d': { together: 4, shared: 10, surplus: -0.4 },
    'a|c': { together: 9, shared: 10, surplus: 4.6 },  // sempre insieme, ora avversari
    'b|d': { together: 2, shared: 3, surplus: 0.7 },   // poche partite in comune: ignorata
    'a|d': { together: 2, shared: 10, surplus: -2.4 }, // avversari con surplus negativo: non è una "divisione"
  };
  const notes = proposalPairNotes({ teamA: ['a', 'b'], teamB: ['c', 'd'] }, pairs, 2, 5);
  assert.deepEqual(notes.reunited.map(x => x.a + x.b), ['ab', 'cd']);
  assert.deepEqual(notes.split.map(x => x.a + x.b), ['ac']);
  assert.deepEqual([notes.split[0].together, notes.split[0].shared], [9, 10]);
  assert.deepEqual(proposalPairNotes({ teamA: ['a', 'b'], teamB: ['c', 'd'] }, pairs, 1, 5).reunited.map(x => x.a + x.b), ['ab']);
  assert.deepEqual(proposalPairNotes({ teamA: ['a'], teamB: ['b'] }, {}, 2, 5), { reunited: [], split: [] });
});

test('teamsShareText: testo pronto per la chat', () => {
  assert.equal(teamsShareText(['A', 'B'], ['C']), '⚽ Squadre di stasera\n\nSquadra A: A, B\nSquadra B: C');
});

// ─── Inserimento partita ──────────────────────────────────────────────────────
test('scoreFromActions: gol e autogol', () => {
  assert.deepEqual(scoreFromActions(['a', 'b'], m1.actions), { sA: 2, sB: 1 });
  assert.deepEqual(scoreFromActions(['a', 'c'], m2.actions), { sA: 1, sB: 1 });
});

test('buildMatchStats: ricostruisce esattamente le stats salvate', () => {
  assert.deepEqual(buildMatchStats(['a', 'b'], ['c', 'd'], m1.actions), m1.stats);
  assert.deepEqual(buildMatchStats(['a', 'c'], ['b', 'd'], m2.actions), m2.stats);
});

test('buildMatchStats: squadre sbilanciate, il bonus si divide per la propria squadra', () => {
  const stats = buildMatchStats(['a', 'b', 'c'], ['d', 'e'], []);
  assert.equal(stats.a.teamSize, 3);
  assert.equal(stats.d.teamSize, 2);
  assert.equal(stats.a.result, 'D');
});

test('draftFromMatch + buildMatchStats: modificare una partita senza cambiarla non altera nulla', () => {
  [m1, m2].forEach(m => {
    const d = draftFromMatch(m);
    assert.equal(d.editId, m.id);
    assert.equal(d.season, m.season);
    assert.deepEqual(buildMatchStats(d.teamA, d.teamB, d.goals), m.stats);
    assert.notEqual(d.goals[0], m.actions[0]); // copia, non riferimento
  });
});

test('isMatchEditable: solo le partite con elenco azioni', () => {
  assert.equal(isMatchEditable(m1), true);
  assert.equal(isMatchEditable(m3), false);
  assert.equal(isMatchEditable({ ...m3, actions: [] }), true); // uno 0-0 è modificabile
});

test('reconcileActions: azioni coerenti restano identiche', () => {
  const r = reconcileActions(['a', 'b'], ['c', 'd'], m1.actions);
  assert.deepEqual(r, { goals: m1.actions, dropped: 0, adjusted: 0 });
});

test('reconcileActions: elimina le azioni di chi è uscito dalle squadre', () => {
  const r = reconcileActions(['b'], ['c', 'd'], m1.actions); // a rimosso
  assert.equal(r.dropped, 2);
  assert.deepEqual(r.goals.map(g => g.id), ['x2']);
});

test('reconcileActions: toglie assist e portiere finiti nella squadra sbagliata', () => {
  // b passa nella squadra B: non può più essere assist di a, né portiere sul gol di c.
  const r = reconcileActions(['a'], ['b', 'c', 'd'], m1.actions);
  assert.equal(r.dropped, 0);
  assert.equal(r.adjusted, 2);
  assert.equal('assistId' in r.goals[0], false);
  assert.equal(r.goals[0].keeperId, 'd');
  assert.equal('keeperId' in r.goals[1], false);
  assert.equal(m1.actions[0].assistId, 'b'); // l'originale non viene modificato
});

test('reconcileActions: sull\'autogol il portiere è della squadra di chi lo ha fatto', () => {
  const og = [{ id: 'o', type: 'owngoal', scorerId: 'd', keeperId: 'a', assistId: 'b' }];
  const r = reconcileActions(['a', 'c'], ['b', 'd'], og);
  assert.deepEqual(r.goals, [{ id: 'o', type: 'owngoal', scorerId: 'd' }]);
  assert.equal(r.adjusted, 1);
});

// ─── Giocatori e date ─────────────────────────────────────────────────────────
test('playerNameError: vuoto, lungo, caratteri vietati, doppione', () => {
  assert.equal(playerNameError('Nuovo', players), null);
  assert.equal(playerNameError("D'Angelo", players), null);
  assert.match(playerNameError('   ', players), /vuoto/);
  assert.match(playerNameError('x'.repeat(31), players), /massimo/);
  assert.match(playerNameError('<b>x', players), /caratteri/);
  assert.match(playerNameError(' a ', players), /Esiste/);
  assert.equal(playerNameError('A', players, 'a'), null); // rinominare se stessi è ammesso
});

test('localDateString e isValidDateString', () => {
  assert.equal(localDateString(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  assert.equal(isValidDateString('2026-11-30'), true);
  assert.equal(isValidDateString('2026-02-30'), false);
  assert.equal(isValidDateString('30/11/2026'), false);
  assert.equal(isValidDateString(''), false);
});

// ─── Invarianti sui dati reali ────────────────────────────────────────────────
// Valgono per qualunque dato prodotto dall'app: se un giorno falliscono, o i dati
// sono stati toccati a mano o la logica di inserimento è cambiata in modo incompatibile.

test('dati reali: ogni partita con azioni si ricostruisce identica dal wizard', () => {
  const editable = real.matches.filter(isMatchEditable);
  assert.ok(editable.length > 0);
  editable.forEach(m => {
    const d = draftFromMatch(m);
    const rec = reconcileActions(d.teamA, d.teamB, d.goals);
    assert.equal(rec.dropped + rec.adjusted, 0, `azioni incoerenti nella partita ${m.id}`);
    assert.deepEqual(buildMatchStats(d.teamA, d.teamB, rec.goals), m.stats, `stats diverse nella partita ${m.id}`);
  });
});

test('dati reali: risultato e bonus coerenti in ogni partita', () => {
  real.matches.forEach(m => {
    const { sA, sB } = matchScore(m);
    const size = { A: 0, B: 0 };
    Object.values(m.stats).forEach(ps => { size[ps.team]++; });
    Object.values(m.stats).forEach(ps => {
      const mine = ps.team === 'A' ? sA : sB, theirs = ps.team === 'A' ? sB : sA;
      assert.equal(ps.result, mine > theirs ? 'W' : mine < theirs ? 'L' : 'D', `risultato errato nella partita ${m.id}`);
      assert.equal(ps.teamSize, size[ps.team], `teamSize errato nella partita ${m.id}`);
    });
  });
});

test('dati reali: la classifica contiene tutte le presenze', () => {
  const rows = calculateStandings(real.players, real.matches, null);
  const totalPlayed = real.matches.reduce((s, m) => s + Object.keys(m.stats).length, 0);
  assert.equal(rows.reduce((s, r) => s + r.played, 0), totalPlayed);
});
