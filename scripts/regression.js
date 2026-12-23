const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadModule, SRC } = require('./load');
const { normalizeDraw, mergeDraws, parseGameData } = loadModule(SRC + '/data/parser');
const { GAMES, MODEL_IDS } = loadModule(SRC + '/constants');
const { backtest, startBacktest, seeded } = loadModule(SRC + '/models/backtest');
const { eligible, evaluatePrediction, recordResult } = loadModule(SRC + '/models/learning');
const { predictSimulated } = loadModule(SRC + '/models/predict');
const { bayesianScores } = loadModule(SRC + '/models/scoring');
const date = '2024-02-29';
const result = [1, 2, 3, 4, 5, 6];
const mega = (rec) => normalizeDraw(GAMES.mega645, { date, result, ...rec });
const history = Array.from({ length: 8 }, (_, i) => ({
  date: '2024-01-0' + (i + 1),
  result: [1, 2, 3, 4, 5, 6 + i],
}));
test('calendar, syntax, bounds and uniqueness', () => {
  for (const bad of ['2023-02-29', '2024-13-01', '01/01/2024']) assert.equal(mega({ date: bad }), null);
  for (const n of [0, 46, 5, '6x', 6.5, null, true])
    assert.equal(mega({ result: [1, 2, 3, 4, 5, n] }), null);
  assert.deepEqual(mega({ result: ['06', 5, 4, 3, 2, 1] }).main, result);
  assert.equal(parseGameData('mega645', 'bad\n' + JSON.stringify({ date, result })).length, 1);
});
test('Power bonus preserved but not counted', () => {
  const actual = normalizeDraw(GAMES.power655, { date, result: [...result, 7] });
  assert.equal(actual.bonus, 7);
  assert.equal(evaluatePrediction('power655', { numbers: [7] }, actual).hits, 0);
  assert.equal(normalizeDraw(GAMES.power655, { date, result: [...result, 6] }), null);
});
test('Loto orders numeric IDs, replaces corrections, separates special pool', () => {
  const a = { date, result, id: '10' };
  const b = { ...a, id: '09', result: [1, 2, 3, 4, 5, 1] };
  const draws = mergeDraws('loto535', [a, b, a, { ...a, result: [1, 2, 3, 4, 5, 12] }]);
  assert.deepEqual(
    draws.map((d) => d.special[0]),
    [1, 12],
  );
  assert.equal(evaluatePrediction('loto535', { numbers: [1], special: [1] }, draws[0]).hits, 2);
  assert.equal(mergeDraws('loto535', [{ date, result: [1, 2, 3, 4, 5, 13] }]).length, 0);
});
test('Max 3D keeps zeros and counts a match once', () => {
  const actual = normalizeDraw(GAMES.max3d, { date, prizes: { special: [0, '07'], first: [7] } });
  assert.deepEqual(actual.all, ['000', '007', '007']);
  assert.equal(evaluatePrediction('max3d', { numbers: ['007', '007'] }, actual).hits, 1);
  assert.throws(() => backtest('max3d', [actual], { warmup: 1 }));
});
test('Vietnam date boundary and repeat scoring', () => {
  const p = { gameId: 'mega645', createdAt: '2024-02-28T16:59:59Z' };
  assert.ok(eligible(p, p.gameId, { date }));
  assert.ok(!eligible({ ...p, createdAt: '2024-02-28T17:00:00Z' }, p.gameId, { date }));
  assert.ok(!eligible({ ...p, result: {} }, p.gameId, { date }));
  assert.deepEqual(recordResult({}, p.gameId, [], mega({})).stats, {});
});
test('Bayesian categorical distribution sums to one', () => {
  const s = bayesianScores([result, result], 1, 45);
  assert.ok(Math.abs(Object.values(s).reduce((a, b) => a + b) - 1) < 1e-10);
});
test('walk forward is repeatable, order independent and prefix invariant', () => {
  const opts = { warmup: 3, limit: 10, sims: 10 };
  const step = startBacktest('mega645', history, opts);
  assert.deepEqual(step().rows, backtest('mega645', history.slice(0, 4), opts).rows);
  const r = backtest('mega645', history, opts);
  assert.deepEqual(r, backtest('mega645', [...history].reverse(), opts));
  assert.equal(r.count, 5);
  assert.equal(r.rows[0].delta, 0);
  assert.equal(r.expected, 0.8);
  assert.throws(() => backtest('mega645', history, { limit: 0 }));
});
for (const game of Object.values(GAMES))
  test(game.name + ' • six simulation models', () => {
    for (const model of MODEL_IDS) {
      const p = predictSimulated(game.id, [], model, {}, {}, 10, seeded(123));
      assert.equal(new Set(p.numbers).size, game.mainCount || game.sets);
      assert.ok(p.consensus > 0 && p.consensus <= 1);
      assert.equal(p.special.length, game.special?.count || 0);
      assert.ok(p.numbers.every((n) => (game.sets ? /^\d{3}$/.test(n) : n >= 1 && n <= game.mainMax)));
    }
  });
test('quick input keeps special equal to a main number', () => {
  const { parseQuick } = loadModule(SRC + '/data/parser');
  const read = (text) => parseQuick(GAMES.loto535, date, text);
  assert.deepEqual(read('1 2,3,4,5 05').special, [5]);
  for (const bad of ['1 2 3 4 5', '1 2 3 4 5 -6', '1 2 3 4 5 6 7']) assert.equal(read(bad), null);
});
