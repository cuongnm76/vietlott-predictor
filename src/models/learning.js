// AI tự học: so khớp dự đoán với kết quả thực tế, cập nhật thống kê và
// tự điều chỉnh trọng số + THAM SỐ của các mô hình để tăng độ chính xác.
import { GAMES, RESULT_IDS, DEFAULT_PARAMS } from '../constants';
import { evalMainHits, DEFAULT_ADAPTIVE_WEIGHTS } from './predict';

export function emptyStats() {
  return {}; // stats[gameId][modelId] = {...}
}

// 5 thành phần của AI ensemble
const ENSEMBLE_COMPONENTS = ['frequency', 'markov', 'bayesian', 'gap', 'random'];
const DEFAULT_WEIGHTS = { frequency: 0.3, markov: 0.15, bayesian: 0.25, gap: 0.2, random: 0.1 };

export function ensure(stats, gameId, modelId) {
  if (!stats[gameId]) stats[gameId] = {};
  if (!stats[gameId][modelId]) {
    stats[gameId][modelId] = {
      count: 0, // số dự đoán đã đánh giá
      totalHits: 0,
      totalPossible: 0,
      hitRate: 0,
      bestHits: 0,
      history: [], // [{date, hits, possible}]
      adaptiveWeights: { ...DEFAULT_WEIGHTS },
    };
  }
  // tương thích dữ liệu cũ (chỉ có 3 thành phần): bổ sung thành phần thiếu
  const w = stats[gameId][modelId].adaptiveWeights;
  if (w) {
    for (const k of ENSEMBLE_COMPONENTS) {
      if (w[k] == null) w[k] = DEFAULT_WEIGHTS[k];
    }
  }
  return stats[gameId][modelId];
}

// So khớp 1 dự đoán với 1 kết quả thực tế.
export function evaluatePrediction(gameId, prediction, actual) {
  const game = GAMES[gameId];
  if (game.type === 'xsmb') {
    const occurrences = actual.main.filter((x) => x === prediction.numbers[0]).length;
    return { hits: Number(occurrences > 0), possible: 1, occurrences };
  }
  if (game.type === 'digit3') {
    // Trúng khi số dự đoán xuất hiện ở BẤT KỲ giải nào của cả kỳ quay
    const predicted = (prediction.numbers || []).map((s) => String(s).padStart(3, '0'));
    const pool = (actual.all && actual.all.length ? actual.all : actual.special || []).map((s) =>
      String(s).padStart(3, '0'),
    );
    const realSet = new Set(pool);
    let hits = 0;
    for (const p of new Set(predicted)) if (realSet.has(p)) hits++;
    return { hits, possible: game.sets };
  }
  // standard
  const realMain = new Set(actual.main || []);
  let hits = 0;
  for (const n of new Set(prediction.numbers || [])) if (realMain.has(n)) hits++;
  let possible = game.mainCount;
  if (game.special && prediction.special && actual.special) {
    const realSpecial = new Set(actual.special);
    for (const n of prediction.special) if (realSpecial.has(n)) hits++;
    possible += game.special.count;
  }
  return { hits, possible };
}

// Cập nhật thống kê 1 mô hình
export function applyEval(stat, date, hits, possible) {
  stat.count += 1;
  stat.totalHits += hits;
  stat.totalPossible += possible;
  stat.hitRate = stat.totalPossible > 0 ? stat.totalHits / stat.totalPossible : 0;
  if (hits > stat.bestHits) stat.bestHits = hits;
  stat.history.push({ date, hits, possible, rate: possible ? hits / possible : 0 });
  if (stat.history.length > 200) stat.history.shift();
}

// One observation per model per draw, irrespective of how many batches were saved.
function tuneAdaptiveWeights(stats, gameId, learningRate, observations) {
  const adaptive = ensure(stats, gameId, 'adaptive');
  const w = adaptive.adaptiveWeights || (adaptive.adaptiveWeights = { ...DEFAULT_WEIGHTS });
  const rates = adaptive.drawRates || (adaptive.drawRates = {});
  const lr = Math.min(1, Math.max(0, learningRate));
  const target = {};
  let total = 0;
  for (const k of ENSEMBLE_COMPONENTS) {
    const stat = stats[gameId][k];
    const sample = observations[k];
    if (sample) {
      // Seed from saved v1/v2 statistics, excluding the just-recorded batch.
      const aggregate =
        rates[k] ||
        (rates[k] = {
          sum: (stat.totalHits - sample.hits) / sample.possible,
          count: stat.count - sample.count,
        });
      aggregate.sum += sample.sum / sample.count;
      aggregate.count++;
    }
    target[k] = 0.04 + (rates[k] ? rates[k].sum / rates[k].count : stat?.hitRate || 0);
    total += target[k];
  }
  let sum = 0;
  for (const k of ENSEMBLE_COMPONENTS) {
    w[k] = (1 - lr) * (w[k] ?? DEFAULT_WEIGHTS[k]) + (lr * target[k]) / total;
    sum += w[k];
  }
  for (const k of ENSEMBLE_COMPONENTS) w[k] /= sum;
  adaptive.learningSteps = (adaptive.learningSteps || 0) + 1;
}

// Lưới tham số có thể tinh chỉnh cho từng mô hình: [min, max, step]
const TUNE_GRID = {
  frequency: { weightFactor: [0.5, 2.0, 0.1], minOccurrences: [1, 10, 1] },
  markov: { order: [1, 5, 1], smoothing: [0.1, 1.0, 0.1] },
  bayesian: { alpha: [0.1, 2.0, 0.1], halfLife: [10, 100, 5] },
  gap: { gapPower: [0.5, 2.0, 0.1], mixFreq: [0, 1.0, 0.05] },
  adaptive: {
    decayFactor: [0.5, 1.0, 0.05],
    windowSize: [10, 100, 5],
    learningRate: [0.1, 1.0, 0.1],
  },
};
const INT_PARAMS = new Set(['order', 'minOccurrences', 'windowSize', 'halfLife']);

function clampN(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function snap(v, step, lo, hi, isInt) {
  let r = Math.round(v / step) * step;
  r = clampN(r, lo, hi);
  return isInt ? Math.round(r) : Math.round(r * 1000) / 1000;
}

// AI tinh chỉnh THAM SỐ của từng mô hình bằng "coordinate ascent":
// với mỗi tham số, thử giá trị hiện tại và 2 lân cận, chọn giá trị cho nhiều
// số trúng nhất khi dự đoán lại kỳ vừa quay từ dữ liệu lịch sử, rồi dịch dần
// tham số về phía tốt nhất theo tốc độ học. Chỉ áp dụng cho giải dạng số.
export function tuneParameters(stats, gameId, history, actual, baseParams = {}, lr = 0.3) {
  const game = GAMES[gameId];
  if (game.type !== 'standard') return stats;
  if (!history || history.length < 20 || !actual || !actual.main) return stats;
  const hist = history.slice(-150); // giới hạn chi phí tính toán

  for (const modelId of ['frequency', 'markov', 'bayesian', 'gap', 'adaptive']) {
    const grid = TUNE_GRID[modelId];
    const stat = ensure(stats, gameId, modelId);
    const start = {
      ...DEFAULT_PARAMS[modelId],
      ...(baseParams[modelId] || {}),
      ...(stat.params || {}),
    };
    const weights = stat.adaptiveWeights;
    const tuned = { ...start };
    for (const key of Object.keys(grid)) {
      const [lo, hi, step] = grid[key];
      const isInt = INT_PARAMS.has(key);
      const base = tuned[key] ?? lo;
      const candidates = [base, clampN(base + step, lo, hi), clampN(base - step, lo, hi)];
      let bestVal = base;
      let bestHits = -1;
      for (const v of candidates) {
        const trial = { ...tuned, [key]: v };
        const hits = evalMainHits(gameId, hist, actual, modelId, trial, weights);
        if (hits > bestHits) {
          bestHits = hits;
          bestVal = v;
        }
      }
      // A fractional grid step would round back to base at the default learning rate.
      const moved = lr > 0 ? bestVal : base;
      tuned[key] = snap(moved, step, lo, hi, isInt);
    }
    stat.params = tuned;
    stat.lastTunedAt = actual.date;
  }
  return stats;
}

// Ghi nhận 1 kết quả thực tế: đánh giá mọi dự đoán phù hợp, cập nhật thống kê,
// AI điều chỉnh trọng số adaptive VÀ tinh chỉnh tham số các mô hình.
// history: các kỳ quay TRƯỚC kỳ `actual` (để đánh giá tham số trung thực).
// Trả về { stats, evaluated: [{id, hits, possible}] }
export function recordResult(
  stats,
  gameId,
  predictions,
  actual,
  history = [],
  baseParams = {},
  learningRate = 0.3,
) {
  const evaluated = [];
  if (!predictions.length) return { stats, evaluated };
  const observations = {};
  for (const pred of predictions) {
    const r = evaluatePrediction(gameId, pred, actual);
    const stat = ensure(stats, gameId, pred.model);
    const sample =
      observations[pred.model] ||
      (observations[pred.model] = { sum: 0, count: 0, hits: 0, possible: r.possible });
    sample.sum += r.hits / r.possible;
    sample.count++;
    sample.hits += r.hits;
    applyEval(stat, actual.date, r.hits, r.possible);
    evaluated.push({ id: pred.id, hits: r.hits, possible: r.possible, digitHits: r.digitHits });
  }
  // AI cập nhật trọng số adaptive sau khi đã có hiệu suất mới
  if (GAMES[gameId].type === 'xsmb') {
    const ai = ensure(stats, gameId, 'adaptive');
    ai.learningSteps = (ai.learningSteps || 0) + 1;
    const samples = ENSEMBLE_COMPONENTS.flatMap((model) =>
      (stats[gameId][model]?.history || []).map((r) => ({
        day: Date.parse(r.date) / 86400000,
        model,
        hits: r.hits,
      })),
    );
    weightModels(stats[gameId], ai, learningRate, samples);
  } else tuneAdaptiveWeights(stats, gameId, learningRate, observations);
  // AI tinh chỉnh tham số từng mô hình để tối ưu độ chính xác
  tuneParameters(stats, gameId, history, actual, baseParams, learningRate);
  return { stats, evaluated };
}

// Tổng hợp để hiển thị thống kê / so sánh mô hình
export function summarizeStats(stats, gameId) {
  const out = {};
  const g = stats[gameId] || {};
  RESULT_IDS.forEach((m) => {
    const s = g[m];
    out[m] = s
      ? { hitRate: s.hitRate, count: s.count, bestHits: s.bestHits, totalHits: s.totalHits }
      : { hitRate: 0, count: 0, bestHits: 0, totalHits: 0 };
  });
  return out;
}

// Khuyến nghị mô hình tốt nhất (theo hitRate, ưu tiên có dữ liệu)
export function recommendModel(stats, gameId) {
  const summary = summarizeStats(stats, gameId);
  let best = 'adaptive';
  let bestRate = -1;
  Object.entries(summary).forEach(([m, s]) => {
    if (s.count > 0 && s.hitRate > bestRate) {
      bestRate = s.hitRate;
      best = m;
    }
  });
  return { model: best, hitRate: bestRate < 0 ? 0 : bestRate };
}

export function weightModels(models, ai, learningRate, samples) {
  const lr = Math.max(0, Math.min(1, learningRate));
  const influence = 1 - Math.pow(1 - lr, ai.learningSteps);
  const keys = Object.keys(DEFAULT_ADAPTIVE_WEIGHTS);
  const rates = Object.fromEntries(keys.map((k) => [k, models[k]?.hitRate || 0]));

  if (samples) {
    const latest = samples.reduce((d, r) => Math.max(d, r.day), -Infinity);
    ai.periods = {};
    for (const k of keys) {
      const own = samples.filter((r) => r.model === k);
      const base = rates[k];
      ai.periods[k] = [30, 90, 180, Infinity].map((days) => {
        const recent = own.filter((r) => latest - r.day < days);
        const hits = recent.reduce((sum, r) => sum + r.hits, 0);
        return days === Infinity
          ? { count: models[k]?.count || 0, hits: models[k]?.totalHits || 0 }
          : { count: recent.length, hits };
      });
      // Shrink short samples toward the lifetime rate by 30 observations.
      rates[k] =
        ai.periods[k].reduce((sum, r) => sum + (r.hits + 30 * base) / (r.count + 30), 0) / 4;
    }
  }
  const total = keys.reduce((sum, k) => sum + rates[k] + 0.04, 0);
  for (const k of keys) {
    const target = (rates[k] + 0.04) / total;
    ai.adaptiveWeights[k] = (1 - influence) * DEFAULT_ADAPTIVE_WEIGHTS[k] + influence * target;
  }
}
