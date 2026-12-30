import { horizonSteps } from './horizons';
import { GAMES, MODEL_IDS, RESULT_IDS, SIM_RANGE } from '../constants';
import { mergeDraws } from '../data/parser';
import { predictBatch } from './predict';
import { emptyStats, recordResult } from './learning';

export function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function startBacktest(
  gameId,
  records,
  { warmup = 50, limit = 100, seed = 42, sims = SIM_RANGE.default } = {},
) {
  const game = GAMES[gameId];
  if (
    !game ||
    !Array.isArray(records) ||
    ![warmup, limit, sims, seed].every(Number.isSafeInteger) ||
    warmup < 1 ||
    limit < 1 ||
    sims < 1 ||
    sims > SIM_RANGE.max
  )
    throw new Error('Cấu hình không hợp lệ');
  const draws = mergeDraws(gameId, records).filter((d) =>
    game.type === 'digit3'
      ? d.all.length === 20
      : gameId !== 'loto535' || [13, 21].includes(d.hour),
  );
  const first = Math.max(warmup, draws.length - limit);
  if (first >= draws.length) throw new Error('Cần ít nhất ' + (warmup + 1) + ' kỳ hợp lệ');
  const stats = emptyStats();
  const rng = MODEL_IDS.map((_, i) => seeded(seed + i * 2654435761));
  const advance = game.type === 'xsmb' ? horizonSteps(draws, first) : null;
  let expected = 0;
  let index = first;
  return function step() {
    if (index >= draws.length) throw new Error('Đã hoàn thành');
    const history = draws.slice(0, index);
    const state = stats[gameId] || {};
    const params = Object.fromEntries(MODEL_IDS.map((m) => [m, state[m]?.params]));
    const predictions = predictBatch(gameId, history, params, state, sims, rng, advance?.());
    const actual = draws[index++];
    recordResult(stats, gameId, predictions, actual, history);
    expected +=
      game.type === 'xsmb'
        ? new Set(actual.main).size / 100
        : game.type === 'digit3'
          ? (game.sets * new Set(actual.all).size) / 1000
          : game.mainCount ** 2 / game.mainMax + (game.special ? 1 / game.special.max : 0);
    const count = index - first;
    const rows = RESULT_IDS.map((model) => {
      const hits = stats[gameId][model].totalHits;
      return {
        model,
        hits,
        mean: hits / count,
        delta: (hits - stats[gameId].random.totalHits) / count,
      };
    });
    return {
      count,
      total: draws.length - first,
      from: draws[first].date,
      to: actual.date,
      expected: expected / count,
      rows,
      done: index === draws.length,
    };
  };
}

export function backtest(gameId, records, options) {
  const step = startBacktest(gameId, records, options);
  let result;
  do {
    result = step();
  } while (!result.done);
  return result;
}
