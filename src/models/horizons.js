// Walk forward over the last 90 known outcomes. Only the current prefix
// contributes to scores. State stays local to one prediction batch.
export const horizons = [7, 30, 90, 180, 365, 730, 1825, 3650, Infinity];
const keys = ['frequency', 'markov', 'bayesian', 'gap'];
const vector = () => new Float64Array(100);
const fields = (fn) => Object.fromEntries(keys.map((k) => [k, fn()]));

function scale(v) {
  const min = Math.min(...v),
    span = Math.max(...v) - min;
  for (let n = 0; n < 100; n++) v[n] = span ? (v[n] - min) / span : 0;
  return v;
}

function* frame(rows, days, first, params, outputFrom) {
  const freq = params.frequency || {},
    mark = params.markov || {};
  const bay = params.bayesian || {},
    gap = params.gap || {};
  const order = Math.max(1, Math.round(mark.order ?? 1)),
    smooth = mark.smoothing ?? 0.5;
  const decay = Math.pow(0.5, 1 / Math.max(1, bay.halfLife ?? 30));
  const counts = vector(),
    last = vector().fill(-1),
    posterior = vector();
  const transitions = Array.from({ length: 100 }, vector),
    totals = vector();
  const merit = fields(() => 0),
    losses = fields(() => []);
  let start = 0;
  function transition(i, sign) {
    for (const a of rows[i].context) {
      const line = transitions[a],
        nums = rows[i].main;
      totals[a] += sign * nums.length;
      for (const b of nums) line[b] += sign;
    }
  }
  let scores;
  for (let end = first; end < rows.length; end++) {
    const cutoff = rows[end - 1].day - days + 1;
    if (end === first) {
      while (rows[start].day < cutoff) start++;
      for (let i = start; i < end; i++) {
        const mass = Math.pow(decay, end - i - 1);
        for (const n of rows[i].main) {
          counts[n]++;
          posterior[n] += mass;
          last[n] = i;
        }
        if (i >= start + order) transition(i, 1);
      }
    } else {
      for (let n = 0; n < 100; n++) posterior[n] *= decay;
      for (const n of rows[end - 1].main) {
        counts[n]++;
        posterior[n]++;
        last[n] = end - 1;
      }
      if (end - 1 >= start + order) transition(end - 1, 1);
      while (rows[start].day < cutoff) {
        if (start + order < end) transition(start + order, -1);
        const mass = Math.pow(decay, end - start - 1);
        for (const n of rows[start].main) {
          counts[n]--;
          posterior[n] -= mass;
        }
        start++;
      }
    }
    scores = fields(vector);
    const len = end - start,
      mix = gap.mixFreq ?? 0.3;
    const normalized = scale(counts.slice());
    for (let n = 0; n < 100; n++) {
      const c = counts[n];
      scores.frequency[n] =
        c >= (freq.minOccurrences ?? 2) ? Math.pow(c, freq.weightFactor ?? 1) : c * 0.001;
      scores.bayesian[n] = Math.max(0, posterior[n]) + (bay.alpha ?? 0.5);
      scores.gap[n] = Math.pow(
        (end - Math.max(start - 1, last[n])) / (len / (c || 1) + 1),
        gap.gapPower ?? 1,
      );
    }
    scale(scores.gap);
    for (let n = 0; n < 100; n++) scores.gap[n] = (1 - mix) * scores.gap[n] + mix * normalized[n];
    for (const a of rows[end].context) {
      const den = totals[a] + 100 * smooth;
      if (totals[a])
        for (let n = 0; n < 100; n++) scores.markov[n] += (transitions[a][n] + smooth) / den;
    }
    const norms = {};
    for (const k of keys) {
      const v = scores[k];
      // Normalize to a probability vector and score with a quadratic loss
      // relative to uniform. Repeated endings retain their empirical mass.
      let sum = 0;
      for (let n = 0; n < 100; n++) sum += v[n];
      let norm = 0;
      for (let n = 0; n < 100; n++) {
        v[n] = sum ? v[n] / sum : 0.01;
        norm += v[n] * v[n];
      }
      norms[k] = norm;
    }
    if (end >= outputFrom) yield { merit, scores };
    if (end < rows.length - 1) {
      for (const k of keys) {
        const v = scores[k];
        const actual = rows[end].main;
        let match = 0;
        for (const n of actual) match += v[n];
        const gain = (2 * match) / actual.length - norms[k] - 0.01;
        losses[k].push(gain);
        merit[k] += gain;
        if (losses[k].length > 90) merit[k] -= losses[k].shift();
      }
    }
  }
}

export function multiWindow(draws, params = {}) {
  if (!draws.length) return null;
  return horizonSteps(draws, draws.length, params)();
}

export function horizonSteps(draws, outputFrom, params = {}) {
  const order = Math.max(1, Math.round(params.markov?.order ?? 1));
  const rows = draws.map((d) => ({ main: d.main, day: Date.parse(d.date) / 86400000 }));
  rows.push({});
  for (let i = 0; i < rows.length; i++) {
    const context = new Set();
    for (let j = Math.max(0, i - order); j < i; j++) for (const n of rows[j].main) context.add(n);
    rows[i].context = context;
  }
  const first = Math.max(1, outputFrom - 90);
  const streams = horizons.map((days) => frame(rows, days, first, params, outputFrom));
  let index = outputFrom;
  return () => {
    const frames = streams.map((stream) => stream.next().value);
    return blend(frames, Math.min(90, index++ - 1));
  };
}

function blend(frames, checks) {
  const weights = {},
    scores = fields(vector);
  for (const k of keys) {
    const best = Math.max(...frames.map((f) => f.merit[k]));
    const mass = frames.map((f) => Math.exp(Math.max(-6, 2 * (f.merit[k] - best))));
    const total = mass.reduce((a, b) => a + b, 0);
    weights[k] = mass.map((m) => m / total);
    frames.forEach((f, i) => {
      for (let n = 0; n < 100; n++) scores[k][n] += weights[k][i] * f.scores[k][n];
    });
  }
  return { scores, weights, checks };
}
