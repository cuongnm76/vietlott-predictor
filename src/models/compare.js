import { eligible, recordResult, evaluatePrediction } from './learning';

export function drawKey(draw) {
  return JSON.stringify([
    draw.date,
    draw.main || draw.numbers || draw.special,
    draw.special || [],
    draw.all || null,
  ]);
}

export function compareResult(gameId, actual, predictions, stats, draws, params, now = Date.now()) {
  const key = drawKey(actual);
  const sameDraw = (p) =>
    p.gameId === gameId &&
    p.result &&
    (p.result.key ||
      drawKey({ ...p.result, main: actual.main ? p.result.numbers : p.result.special })) === key;
  const targets = predictions.filter(
    (p) => eligible(p, gameId, actual, now) && !p.knownDraws?.includes(key),
  );
  const previous = predictions.filter(sameDraw);
  const pending = new Set(targets);
  // Display retrospective matches without feeding already known outcomes to training.
  const preview = predictions
    .filter((p) => p.gameId === gameId && !p.result && !pending.has(p))
    .map((p) => ({ ...p, preview: true, result: evaluatePrediction(gameId, p, actual) }));
  if (previous.length || !targets.length) {
    return { predictions, stats, related: [...previous, ...preview], evaluatedCount: 0 };
  }
  const history = draws.filter((d) => d.date < actual.date);
  const next = JSON.parse(JSON.stringify(stats));
  const { evaluated } = recordResult(
    next,
    gameId,
    targets,
    actual,
    history,
    params,
    params.adaptive?.learningRate,
  );
  const scores = new Map(evaluated.map((e) => [e.id, e]));
  const updated = predictions.map((p) => {
    const score = scores.get(p.id);
    if (!score || !pending.has(p)) return p;
    return {
      ...p,
      result: {
        key,
        date: actual.date,
        numbers: actual.main || actual.special,
        special: actual.special,
        all: actual.all || null,
        hits: score.hits,
        possible: score.possible,
      },
    };
  });
  return {
    predictions: updated,
    stats: next,
    related: [...updated.filter(sameDraw), ...preview],
    evaluatedCount: evaluated.length,
  };
}
