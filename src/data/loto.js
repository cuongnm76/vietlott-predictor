// Viet Nam is UTC+7 all year. Use the batch timestamp for all seven rows.
export function nextLotoDraw(ms = Date.now()) {
  const vn = new Date(ms + 7 * 3600000);
  const h = vn.getUTCHours();
  if (h >= 21) vn.setUTCDate(vn.getUTCDate() + 1);
  return { date: vn.toISOString().slice(0, 10), hour: h >= 13 && h < 21 ? 21 : 13 };
}

export function lotoTarget(p) {
  if (!p || p.gameId !== 'loto535') return null;
  if (p.target) return p.target;
  // Do not assign an invented hour to a legacy result already scored.
  if (p.result) return p.result.hour ? { date: p.result.date, hour: p.result.hour } : null;
  const ms = Number.isFinite(p.batch) ? p.batch : Date.parse(p.createdAt);
  return Number.isFinite(ms) ? nextLotoDraw(ms) : null;
}

export function sameSlot(a, b) {
  return !!a && !!b && a.date === b.date && a.hour === b.hour;
}

export function lotoLabel(target) {
  return target ? target.hour + 'h • ' + target.date.split('-').reverse().join('/') : 'Chưa rõ giờ quay';
}

// Exclude a preloaded result for the target slot and any later slots.
export function beforeLotoTarget(draw, target) {
  return (
    draw.date < target.date ||
    (draw.date === target.date && [13, 21].includes(draw.hour) && draw.hour < target.hour)
  );
}
