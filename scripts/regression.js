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
  assert.ok(eligible({ ...p, createdAt: '2024-02-28T17:00:00Z' }, p.gameId, { date }));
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

const { migrateStorage } = loadModule(SRC + '/storage/migrate');
const { STORAGE_KEYS } = loadModule(SRC + '/constants');
function legacyStore() {
  const entries = new Map([
    ['vp:settings', '{"simulations":250}'],
    ['vp:predictions', '[{"id":"old","result":{"hits":2}}]'],
    ['vp:modelStats', '{"mega645":{"adaptive":{"count":7,"params":{"windowSize":40},"adaptiveWeights":{"gap":0.2}}}}'],
    ['vp:lastUpdate', '2025-01-01T00:00:00Z'],
    ['other', 'ignore'],
  ]);
  for (const id of Object.keys(GAMES)) {
    entries.set('vp:draws:' + id, JSON.stringify(history));
    entries.set('vp:history:' + id, '[1,2]');
  }
  return {
    entries, getAllKeys: async () => [...entries.keys()],
    getItem: async key => entries.get(key) ?? null,
    setItem: async (key, value) => entries.set(key, value),
  };
}
test('upgrade retains original bytes and activates all five histories and learned state', async () => {
  const store = legacyStore();
  const before = [...store.entries];
  await migrateStorage(store);
  for (const [key, value] of before) {
    assert.equal(await store.getItem(key), value);
    if (key.startsWith('vp:')) assert.equal(await store.getItem(key.replace('vp:', 'vp:v2:')), value);
  }
  assert.equal(await store.getItem('vp:v2:other'), null);
  assert.equal(JSON.parse(await store.getItem(STORAGE_KEYS.modelStats)).mega645.adaptive.count, 7);
  for (const id of Object.keys(GAMES)) assert.ok(await store.getItem(STORAGE_KEYS.draws(id)));
});
test('resume after write interruption without overwriting newer data or reversing reset', async () => {
  const store = legacyStore();
  const write = store.setItem;
  store.setItem = async (key,value) => {
    if (key === STORAGE_KEYS.modelStats) throw new Error('full');
    return write(key,value);
  };
  await assert.rejects(migrateStorage(store), /full/);
  assert.equal(await store.getItem('vp:v2:migrated'), null);
  store.setItem = write;
  await write(STORAGE_KEYS.settings, '{}');
  await migrateStorage(store);
  assert.equal(await store.getItem(STORAGE_KEYS.settings), '{}');
  await write(STORAGE_KEYS.modelStats, '{}');
  await migrateStorage(store);
  assert.equal(await store.getItem(STORAGE_KEYS.modelStats), '{}');
});

const { compareResult, drawKey } = loadModule(SRC + '/models/compare');
const batch = (offset = 0) => MODEL_IDS.map((model,i) => ({
  id: String(i + offset), gameId:'mega645', model,
  createdAt:'2024-02-29T02:00:00Z', numbers:model === 'frequency' ? result : [7,8,9,10,11,12],
}));
const compare = (predictions, stats = {}) => compareResult('mega645',mega({}),predictions,stats,[],{});
test('same-day save shows every batch, learns once and survives reload',()=>{
  const other = {...batch()[0],gameId:'power655',id:'other'};
  const first = compare([...batch(),...batch(6),other]);
  assert.equal(first.evaluatedCount,12);
  assert.equal(first.related.length,12);
  assert.equal(first.predictions.at(-1).result,undefined);
  const ai = first.stats.mega645.adaptive;
  assert.equal(ai.learningSteps,1);
  assert.equal(ai.drawRates.frequency.count,1);
  assert.equal(ai.drawRates.frequency.sum,1);
  assert.ok(ai.adaptiveWeights.frequency > 0.3);
  const saved = JSON.parse(JSON.stringify(first));
  const again = compare(saved.predictions,saved.stats);
  assert.equal(again.evaluatedCount,0);
  assert.deepEqual(again.related,first.related);
  assert.deepEqual(again.stats,first.stats);
});
test('retrospective comparisons never train or consume pending predictions',()=>{
  const p = batch();
  p[0].knownDraws = [drawKey(mega({}))];
  p[1].createdAt = '2024-02-29T17:00:00Z';
  const r = compare(p.slice(0,2));
  assert.equal(r.related.length,2);
  assert.ok(r.related.every(x=>x.preview));
  assert.deepEqual(r.stats,{});
  assert.ok(r.predictions.every(x=>!x.result));
});
test('a new draw updates learned weights after the first save',()=>{
  const first = compare(batch());
  const next = compareResult('mega645',mega({date:'2024-03-01',result:[7,8,9,10,11,12]}),
    [...batch(10),...first.predictions],first.stats,[],{});
  assert.equal(next.evaluatedCount,6);
  assert.equal(next.stats.mega645.adaptive.learningSteps,2);
  assert.ok(next.stats.mega645.adaptive.adaptiveWeights.frequency <
    first.stats.mega645.adaptive.adaptiveWeights.frequency);
});
