import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import core from '../calcetto-core.js';

const {
  PT, matchPoints, matchScore, matchMvp, seasonList, calculateStandings, sortStandings,
  cumulativePoints, playerMatchLog, calcPlayerProfile, calcTeammateStandings, calcPlayFrequency,
  appearanceCounts, impactRatings, solveLinearSystem, ratingFromImpact, teammatePairFreq, combinations,
  balancedSplits, pickProposals, teamsShareText,
  scoreFromActions, reconcileActions, buildMatchStats, isMatchEditable, draftFromMatch,
  playerNameError, localDateString, isValidDateString,
} = core;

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

// ─── Profili ──────────────────────────────────────────────────────────────────
test('playerMatchLog: una riga per partita in ordine di data', () => {
  const log = playerMatchLog('a', matches);
  assert.deepEqual(log.map(r => r.date), ['2025-12-01', '2026-01-10', '2026-01-17']);
  assert.equal(log[1].points, matchPoints(m1.stats.a));
});

test('calcPlayFrequency: insieme, contro e presenze comuni', () => {
  const { played, rows } = calcPlayFrequency('a', matches, players);
  assert.equal(played, 3);
  const by = Object.fromEntries(rows.map(r => [r.id, r]));
  assert.deepEqual([by.b.together, by.b.against, by.b.shared], [1, 1, 2]);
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

test('teammatePairFreq: conta le coppie nella stessa squadra', () => {
  const freq = teammatePairFreq(matches);
  assert.equal(freq['a|b'], 1);
  assert.equal(freq['a|c'], 1);
  assert.equal(freq['c|d'], 1);
  assert.equal(freq['a|d'], undefined);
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

test('balancedSplits: segnala le coppie già viste', () => {
  const pool = balancedSplits(['a', 'b', 'c', 'd'], {}, { 'a|b': 3, 'c|d': 1 });
  const seenPair = pool.find(c => c.teamA.includes('a') && c.teamA.includes('b') || c.teamB.includes('a') && c.teamB.includes('b'));
  assert.equal(seenPair.pen, 4);
  assert.equal(seenPair.novel, 0);
});

test('pickProposals: la prima è sempre la più equilibrata, le altre preferiscono coppie nuove', () => {
  const pool = [
    { id: 'best', novel: 0, pen: 9 }, { id: 'p2', novel: 1, pen: 5 }, { id: 'p3', novel: 4, pen: 1 }, { id: 'p4', novel: 2, pen: 3 },
  ];
  const picks = pickProposals(pool, 3, () => 0.5);
  assert.deepEqual(picks.map(c => c.id), ['best', 'p3', 'p4']);
  assert.deepEqual(pickProposals([], 3, Math.random), []);
  assert.equal(pickProposals(pool.slice(0, 2), 3, Math.random).length, 2);
});

test('pickProposals: a parità di novità l\'ordine dipende dal caso', () => {
  const pool = [{ id: 'best', novel: 0, pen: 0 }, { id: 'x', novel: 1, pen: 1 }, { id: 'y', novel: 1, pen: 1 }];
  const seq = values => { let i = 0; return () => values[i++]; };
  assert.deepEqual(pickProposals(pool, 3, seq([0.1, 0.9])).map(c => c.id), ['best', 'x', 'y']);
  assert.deepEqual(pickProposals(pool, 3, seq([0.9, 0.1])).map(c => c.id), ['best', 'y', 'x']);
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
const real = JSON.parse(readFileSync(new URL('../calcetto_data.json', import.meta.url), 'utf-8'));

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
