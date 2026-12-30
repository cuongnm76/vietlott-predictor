import { multiWindow } from './horizons';
// Bộ điều phối dự đoán cho 6 mô hình, hỗ trợ cả giải dạng số và dạng 3 chữ số.
// (predict + evalMainHits)
import { GAMES, MODEL_IDS, MODEL_META, DEFAULT_PARAMS } from '../constants';
import {
  randomScores,
  frequencyScores,
  markovScores,
  bayesianScores,
  gapScores,
  normalizeScores,
  range,
} from './scoring';

// Trọng số khởi tạo của AI ensemble (5 thành phần) — sẽ tự học theo kết quả
export const DEFAULT_ADAPTIVE_WEIGHTS = {
  frequency: 0.3,
  markov: 0.15,
  bayesian: 0.25,
  gap: 0.2,
  random: 0.1,
};

// ---- Điểm cho 1 "pool" số (giải dạng standard) ----
function poolScores(modelId, sets, min, max, params, adaptiveWeights, rng = Math.random) {
  if (modelId === 'random') return randomScores(min, max, rng);
  if (modelId === 'frequency') return frequencyScores(sets, min, max, params);
  if (modelId === 'markov') return markovScores(sets, min, max, params);
  if (modelId === 'bayesian') return bayesianScores(sets, min, max, params);
  if (modelId === 'gap') return gapScores(sets, min, max, params);
  // adaptive: AI ensemble kết hợp 5 thành phần với trọng số tự học
  const w = { ...DEFAULT_ADAPTIVE_WEIGHTS, ...(adaptiveWeights || {}) };
  const windowSize = Math.round(params.windowSize ?? 50);
  const windowed = sets.slice(-windowSize);
  const comp = {
    frequency: normalizeScores(
      frequencyScores(windowed, min, max, {
        weightFactor: 1.2,
        minOccurrences: 1,
        decayFactor: params.decayFactor ?? 0.9,
      }),
      min,
      max,
    ),
    markov: normalizeScores(
      markovScores(windowed, min, max, { order: 1, smoothing: 0.5 }),
      min,
      max,
    ),
    bayesian: normalizeScores(
      bayesianScores(sets, min, max, { alpha: 0.5, halfLife: 30 }),
      min,
      max,
    ),
    gap: normalizeScores(gapScores(sets, min, max, { gapPower: 1.0, mixFreq: 0.3 }), min, max),
    random: normalizeScores(randomScores(min, max, rng), min, max),
  };
  let total = 0;
  for (const k of Object.keys(comp)) total += w[k] || 0;
  if (!total) total = 1;
  const out = {};
  for (let n = min; n <= max; n++) {
    let v = 0;
    for (const k of Object.keys(comp)) v += (w[k] || 0) * comp[k][n];
    out[n] = v / total;
  }
  return out;
}

// Chọn top-N theo điểm KHÔNG có yếu tố ngẫu nhiên (dùng để đánh giá tham số)
function topNDeterministic(scores, count, min, max) {
  const items = [];
  for (let n = min; n <= max; n++) items.push({ n, s: scores[n] || 0 });
  items.sort((a, b) => b.s - a.s || a.n - b.n);
  return items.slice(0, count).map((x) => x.n);
}

// Đếm số trúng nếu dùng `params` để dự đoán `actual` từ lịch sử `history`.
// Dùng cho việc AI tự tinh chỉnh tham số (chỉ áp dụng giải dạng số).
export function evalMainHits(
  gameId,
  history,
  actual,
  modelId,
  params,
  adaptiveWeights,
  rng = Math.random,
) {
  const game = GAMES[gameId];
  if (game.type !== 'standard' || !actual || !actual.main) return 0;
  const p = { ...DEFAULT_PARAMS[modelId], ...(params || {}) };
  const scores = poolScores(
    modelId,
    (history || []).map((d) => d.main || []),
    game.mainMin,
    game.mainMax,
    p,
    adaptiveWeights,
    () => 0.5,
  );
  const top = new Set(topNDeterministic(scores, game.mainCount, game.mainMin, game.mainMax));
  let hits = 0;
  for (const n of actual.main) if (top.has(n)) hits++;
  return hits;
}

export const SIM_MAX = 1000;

// Sequential weighted sampling without replacement. Each round starts fresh.
function select(pool, count, model, params, weights, rounds, rng) {
  const { sets, min, max } = pool;
  const ids = range(min, max);
  const scores =
    model === 'random'
      ? null
      : pool.blend || poolScores(model, sets, min, max, params, weights, rng);
  const votes = {};
  if (rounds) {
    const mass = ids.map((x) => (scores ? scores[x] + 0.001 : 1));
    const total = mass.reduce((a, b) => a + b, 0);
    for (let i = 0; i < rounds; i++) {
      const remaining = mass.slice();
      let sum = total;
      for (let j = 0; j < count; j++) {
        let r = rng() * sum;
        let k = 0;
        while (k < ids.length - 1 && r >= remaining[k]) r -= remaining[k++];
        sum -= remaining[k];
        remaining[k] = 0;
        votes[ids[k]] = (votes[ids[k]] || 0) + 1;
      }
    }
  }
  const ranked = ids
    .map((x) => ({
      x,
      score: rounds ? votes[x] || 0 : scores?.[x] || 0,
      tie: rng(),
    }))
    .sort((a, b) => b.score - a.score || b.tie - a.tie);
  const top = ranked.slice(0, count);
  return {
    votes,
    values: top.map((item) => item.x).sort((a, b) => a - b),
    consensus: rounds ? top.reduce((sum, item) => sum + item.score, 0) / (count * rounds) : null,
  };
}

function generate(gameId, draws, model, params, stat, rounds, rng, tally, analysis) {
  const game = GAMES[gameId];
  if (!game || !MODEL_IDS.includes(model)) throw new Error('Giải hoặc mô hình không hợp lệ');
  const digit = game.type === 'digit3';
  if (game.type === 'xsmb' && model !== 'random' && !analysis)
    analysis = multiWindow(draws, { [model]: params });
  let blend = analysis?.scores[model];
  if (analysis && model === 'adaptive') {
    const w = { ...DEFAULT_ADAPTIVE_WEIGHTS, ...stat.adaptiveWeights };
    const noise = randomScores(0, 99, rng);
    const total = Object.values(noise).reduce((a, b) => a + b, 0);
    blend = range(0, 99).map((n) =>
      Object.keys(analysis.scores).reduce(
        (sum, k) => sum + w[k] * analysis.scores[k][n],
        w.random * (total ? noise[n] / total : 0.01),
      ),
    );
  }
  const pick = (pool, count) =>
    select(
      pool,
      count,
      model,
      { ...DEFAULT_PARAMS[model], ...params },
      stat.adaptiveWeights,
      rounds,
      rng,
    );
  const main = digit
    ? pick(
        { sets: draws.map((d) => (d.all || d.special).map(Number)), min: 0, max: 999 },
        game.sets,
      )
    : pick(
        { blend, sets: draws.map((d) => d.main), min: game.mainMin, max: game.mainMax },
        game.mainCount,
      );
  const extra =
    game.special &&
    pick({ ...game.special, sets: draws.map((d) => d.special) }, game.special.count);
  if (tally) {
    addVotes(tally.main, main);
    if (extra) addVotes(tally.special, extra);
  }
  return {
    gameId,
    gameType: game.type,
    model,
    modelName: MODEL_META[model].name,
    numbers: digit ? main.values.map((x) => String(x).padStart(3, '0')) : main.values,
    special: extra?.values || [],
    consensus: main.consensus,
    specialConsensus: extra?.consensus,
    ...(analysis?.weights[model]
      ? { windowWeights: analysis.weights[model], validationCount: analysis.checks }
      : {}),
    sims: rounds,
    createdAt: new Date().toISOString(),
  };
}

export function predict(gameId, draws, model, params, stat = {}, rng = Math.random) {
  return generate(gameId, draws, model, params, stat, 0, rng);
}

export function predictSimulated(
  gameId,
  draws,
  model,
  params,
  stat = {},
  n = 100,
  rng = Math.random,
) {
  return generate(
    gameId,
    draws,
    model,
    params,
    stat,
    Math.max(1, Math.min(SIM_MAX, Math.round(n) || 100)),
    rng,
  );
}

// Simulation votes are used only to fill vacant positions.
function addVotes(pool, selection) {
  for (const [value, count] of Object.entries(selection.votes)) {
    pool[value] = (pool[value] || 0) + count;
  }
}

function ranked(pool) {
  return Object.keys(pool)
    .map(Number)
    .sort((a, b) => pool[b] - pool[a] || a - b);
}

export function selectAggregate(displayedSets, simulations, count) {
  const displayed = {};
  for (const values of displayedSets) {
    for (const x of new Set(values.map(Number))) displayed[x] = (displayed[x] || 0) + 1;
  }
  const selected = new Set(
    ranked(displayed)
      .filter((x) => displayed[x] >= 2)
      .slice(0, count),
  );
  if (selected.size < count) {
    for (const x of ranked(simulations)) {
      selected.add(x);
      if (selected.size === count) break;
    }
  }
  const values = [...selected].sort((a, b) => a - b);
  return {
    values,
    counts: values.map((x) => displayed[x] || 0),
    simulationCounts: values.map((x) => simulations[x] || 0),
  };
}

export function predictBatch(
  gameId,
  draws,
  params = {},
  stats = {},
  n = 100,
  streams = [],
  prepared,
) {
  const game = GAMES[gameId];
  const rounds = Math.max(1, Math.min(SIM_MAX, Math.round(n) || 100));
  const tally = { main: {}, special: {} };
  const analysis = game.type === 'xsmb' ? prepared || multiWindow(draws, params) : null;
  const rows = MODEL_IDS.map((model, i) =>
    generate(
      gameId,
      draws,
      model,
      params[model],
      stats[model] || {},
      rounds,
      streams[i] || Math.random,
      tally,
      analysis,
    ),
  );
  const {
    values: main,
    counts,
    simulationCounts,
  } = selectAggregate(
    rows.map((p) => p.numbers),
    tally.main,
    game.mainCount || game.sets,
  );
  const extra =
    game.special &&
    selectAggregate(
      rows.map((p) => p.special),
      tally.special,
      game.special.count,
    );
  const sourceSets = rows.length;
  rows.push({
    gameId,
    gameType: game.type,
    model: 'aggregate',
    modelName: MODEL_META.aggregate.name,
    numbers: game.type === 'digit3' ? main.map((x) => String(x).padStart(3, '0')) : main,
    special: extra?.values || [],
    sourceSets,
    simulationSets: sourceSets * rounds,
    simulationCounts,
    counts,
    specialCounts: extra?.counts || [],
    specialSimulationCounts: extra?.simulationCounts || [],
    consensus: counts.reduce((a, b) => a + b, 0) / (main.length * sourceSets),
    createdAt: new Date().toISOString(),
  });
  return rows;
}
