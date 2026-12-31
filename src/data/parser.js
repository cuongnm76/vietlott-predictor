// Phân tích dữ liệu .jsonl từ kho vietlott-data và chuẩn hóa
import { normalizeXsmb } from './xsmb';
import { GAMES } from '../constants';

// Tách từng dòng JSON
export function parseJsonl(text) {
  if (!text) return [];
  const out = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t) continue;
    try {
      out.push(JSON.parse(t));
    } catch (e) {
      // bỏ qua dòng hỏng
    }
  }
  return out;
}

// Chuẩn hóa tên giải về khóa chung: special / first / second / third
function normalizePrizeKey(k) {
  const s = (k || '').toLowerCase();
  if (s.includes('đặc') || s.includes('biệt')) return 'special';
  if (s.includes('nhất') || s.includes('nhat')) return 'first';
  if (s.includes('nhì') || s.includes('nhi')) return 'second';
  if (s.includes('ba')) return 'third';
  return null;
}

// Chuẩn hóa 1 bản ghi về dạng dùng chung
export function normalizeDraw(game, rec) {
  const date = rec?.date || rec?.draw_date;
  if (
    !game ||
    typeof date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    return null;
  const id = String(rec.id ?? '').trim();
  if (game.type === 'xsmb') return normalizeXsmb(game,rec,date,id);
  const valid = (x) => ['number', 'string'].includes(typeof x) && /^\d{1,3}$/.test(String(x).trim());
  if (game.type === 'digit3') {
    const prizes = {};
    const limits = { special: 2, first: 4, second: 6, third: 8 };
    for (const [key, values] of Object.entries(rec.result ?? rec.prizes ?? { special: rec.special })) {
      const k = Object.hasOwnProperty.call(limits, key) ? key : normalizePrizeKey(key);
      if (!k || prizes[k] || !Array.isArray(values) || values.length > limits[k] || !values.every(valid))
        return null;
      prizes[k] = values.map((v) => String(Number(v)).padStart(3, '0'));
    }
    if (prizes.special?.length !== game.sets) return null;
    const all = Object.values(prizes).flat();
    return {
      date,
      id,
      prizes,
      special: prizes.special,
      all,
      digits: all.join('').split('').map(Number),
    };
  }
  const raw =
    rec.result ??
    (Array.isArray(rec.main) && Array.isArray(rec.special ?? [])
      ? [...rec.main, ...(rec.special ?? []), ...(rec.bonus == null ? [] : [rec.bonus])]
      : []);
  const size = game.mainCount + (game.special?.count || 0);
  if (
    !Array.isArray(raw) ||
    !raw.every(valid) ||
    (raw.length !== size && !(game.hasBonusInData && raw.length === size + 1))
  )
    return null;
  const main = raw
    .slice(0, game.mainCount)
    .map(Number)
    .sort((a, b) => a - b);
  if (new Set(main).size !== main.length || main.some((n) => n < game.mainMin || n > game.mainMax))
    return null;
  const special = raw.slice(game.mainCount, size).map(Number);
  if (special.some((n) => n < game.special.min || n > game.special.max)) return null;
  const bonus = raw.length > size ? Number(raw[size]) : null;
  if (bonus != null && (bonus < 1 || bonus > game.mainMax || main.includes(bonus))) return null;
  const draw = { date, id, main, special, bonus };
  if (game.id === 'loto535') {
    if (rec.hour != null && ![13, 21].includes(rec.hour)) return null;
    // vietlott-data starts each date with an odd issue, followed by an even issue.
    if (rec.hour != null) draw.hour = rec.hour;
    else if (/^\d+$/.test(id) && Number(id) > 0) draw.hour = Number(id) % 2 ? 13 : 21;
  }
  return draw;
}

export function compareDraws(a, b) {
  return (
    a.date.localeCompare(b.date) ||
    (a.hour || 0) - (b.hour || 0) ||
    (Number(a.id) || 0) - (Number(b.id) || 0)
  );
}

export function mergeDraws(gameId, records) {
  const map = new Map();
  for (const record of records) {
    const d = normalizeDraw(GAMES[gameId], record);
    if (!d) continue;
    let key = d.date;
    if (gameId === 'loto535') {
      const signature = (x) => x.date + '/' + x.main.join(',') + '/' + x.special;
      const fallback = signature(d);
      if (d.hour) {
        map.delete(fallback);
        key += '#' + d.hour;
        const prior = map.get(key);
        if (prior && /^\d+$/.test(prior.id) && !/^\d+$/.test(d.id)) d.id = prior.id;
      } else {
        if (
          [13, 21].some((h) => {
            const known = map.get(key + '#' + h);
            return known && signature(known) === fallback;
          })
        )
          continue;
        key = fallback;
      }
    }
    const old = map.get(key);
    if (
      old &&
      (old.all?.length > d.all?.length || (old.bonus && !d.bonus && String(old.main) === String(d.main)))
    )
      continue;
    map.set(key, d);
  }
  return [...map.values()].sort(compareDraws);
}

export function parseGameData(gameId, text) {
  return mergeDraws(gameId, parseJsonl(text));
}

export function parseQuick(game, date, text) {
  if (!/^\d+(?:[\s,]+\d+)*$/.test(text.trim())) return null;
  return normalizeDraw(game, { date, result: text.trim().split(/[\s,]+/) });
}
