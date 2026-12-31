import { lotoTarget, sameSlot } from '../data/loto';
import { GAMES, MODEL_IDS, RESULT_IDS } from '../constants';
import { evaluatePrediction, ensure, applyEval, weightModels } from './learning';

export function drawKey(draw) {
  return JSON.stringify([
    draw.date,
    draw.hour,
    draw.main || draw.numbers || draw.special,
    draw.special || [],
    draw.all || null,
  ]);
}

// v1 and v2.0.0–1 persisted only the final screen rows, with saved + batch.
function displayed(p) {
  return (
    p.saved === true &&
    p.displayed !== false &&
    Number.isFinite(p.batch) &&
    RESULT_IDS.includes(p.model) &&
    Array.isArray(p.numbers)
  );
}

// A batch shares one timestamp even if rendering finishes after midnight.
export function vietnamDay(ms = Date.now()) {
  const local = new Date(ms + 7 * 3600000);
  return Number.isFinite(local.getTime()) ? local.toISOString().slice(0, 10) : null;
}

export function latestBatch(gameId, predictions, slot) {
  const rows = predictions.filter(
    (p) =>
      p.gameId === gameId &&
      displayed(p) &&
      (!slot || (gameId === 'loto535'
        ? sameSlot(lotoTarget(p), slot)
        : vietnamDay(p.batch) === slot.date)),
  );
  if (!rows.length) return [];
  const latest = rows.reduce((id, p) => Math.max(id, p.batch), -Infinity);
  const group = rows.filter((p) => p.batch === latest);
  const expected = group.some((p) => p.batchSize === RESULT_IDS.length || p.model === 'aggregate')
    ? RESULT_IDS
    : MODEL_IDS;
  if (group.length !== expected.length || !expected.every((m) => group.some((p) => p.model === m)))
    return [];
  return group;
}

function actualFor(p) {
  const r = p.result;
  if (!r?.date || !Array.isArray(r.numbers)) return null;
  return GAMES[p.gameId].type === 'digit3'
    ? { date: r.date, special: r.special || r.numbers, all: r.all }
    : { date: r.date, hour: r.hour, main: r.numbers, special: r.special || [] };
}

// Personal training never calls predict, simulation, grid search or backtest.
// Recompute scores instead of trusting cached hit counts from older versions.
export function learnDisplayed(predictions, learningRate = 0.3) {
  const stats = {};
  const seen = new Set();
  const batches = {};
  const observations = {};
  const rows = predictions
    .filter((p) => displayed(p) && GAMES[p.gameId] && p.result && !p.excluded)
    .sort((a, b) => a.batch - b.batch);
  for (const p of rows) {
    const actual = actualFor(p);
    const key = [p.gameId, p.batch, p.model].join('/');
    if (!actual || seen.has(key)) continue;
    seen.add(key);
    const { hits, possible } = evaluatePrediction(p.gameId, p, actual);
    if (GAMES[p.gameId].type === 'xsmb') {
      const list = observations[p.gameId] || (observations[p.gameId] = []);
      list.push({ day: Date.parse(actual.date) / 86400000, model: p.model, hits });
    }
    applyEval(ensure(stats, p.gameId, p.model), actual.date, hits, possible);
    if (!batches[p.gameId]) batches[p.gameId] = new Set();
    batches[p.gameId].add(p.batch);
  }
  for (const [gameId, models] of Object.entries(stats)) {
    const ai = ensure(stats, gameId, 'adaptive');
    ai.learningSteps = batches[gameId].size;
    ai.samples = RESULT_IDS.reduce((sum, k) => sum + (models[k]?.count || 0), 0);
    weightModels(models, ai, learningRate, observations[gameId]);
  }
  return stats;
}

export function compareResult(gameId, actual, predictions, learningRate = 0.3, replace = false) {
  if (gameId === 'loto535' && ![13, 21].includes(actual.hour))
    throw new Error('Thiếu giờ quay Loto');
  const group = latestBatch(gameId, predictions, actual);
  if (!group.length) throw new Error('Không có lượt dự đoán đầy đủ cho ngày hoặc kỳ đã chọn.');
  const key = drawKey(actual);
  const prior = group.filter((p) => p.result);
  const matches = prior.every((p) => actualFor(p) && drawKey(actualFor(p)) === key);
  if (!matches && !replace) return { needsConfirmation: true, previous: prior[0].result };
  const unchanged = matches && prior.length === group.length;
  const targets = new Set(group);
  const updated = unchanged
    ? predictions
    : predictions.map((p) => {
        if (!targets.has(p)) return p;
        const { hits, possible, occurrences } = evaluatePrediction(gameId, p, actual);
        return {
          ...p,
          excluded: false,
          result: {
            date: actual.date,
            ...(gameId === 'loto535' ? { hour: actual.hour } : {}),
            numbers: actual.main || actual.special,
            special: actual.special,
            all: actual.all || null,
            ...(occurrences == null ? {} : { occurrences }),
            hits,
            possible,
          },
        };
      });
  return {
    predictions: updated,
    stats: learnDisplayed(updated, learningRate),
    related: latestBatch(gameId, updated, actual),
    evaluatedCount: unchanged ? 0 : group.length,
  };
}
