// Order: special, first, second (2), third (6), fourth (4), fifth (6), sixth (3), seventh (4).
const widths = [...Array(10).fill(5), ...Array(10).fill(4), 3, 3, 3, 2, 2, 2, 2];
const header = ['date', 'special', 'prize1'];
[2, 6, 4, 6, 3, 4].forEach((size, i) => {
  for (let j = 1; j <= size; j++) header.push('prize' + (i + 2) + '_' + j);
});

export const XSMB_SOURCES = [
  'khiemdoan/vietnam-lottery-xsmb-analysis',
  'daiduong-eth/vietnam-lottery-xsmb',
];

export function xsmbWindow(now = Date.now()) {
  const vn = new Date(now + 7 * 3600000);
  const end = vn.toISOString().slice(0, 10);
  vn.setUTCFullYear(vn.getUTCFullYear() - 2);
  return { start: vn.toISOString().slice(0, 10), end };
}

export function inWindow(date, window) {
  return date >= window.start && date <= window.end;
}

export function xsmbRows(text, window = xsmbWindow()) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.shift() !== header.join(',')) throw new Error('Sai cấu trúc dữ liệu XSMB');
  const rows = [];
  for (const line of lines) {
    const date = line.slice(0, 10);
    if (!inWindow(date, window)) continue;
    const parts = line.split(',');
    if (
      parts.shift() !== date ||
      parts.length !== 27 ||
      !parts.every((v, i) => /^\d+$/.test(v) && v.length <= widths[i])
    )
      continue;
    rows.push({ date, id: date, prizes: parts.map((v, i) => v.padStart(widths[i], '0')) });
  }
  return rows;
}

export function normalizeXsmb(game, rec, date, id) {
  const count = game.id === 'xsmbLo' ? 27 : 1;
  const prizes = rec.prizes;
  let main = rec.main;
  if (prizes != null) {
    if (
      !Array.isArray(prizes) ||
      prizes.length !== 27 ||
      !prizes.every((v, i) => typeof v === 'string' && v.length === widths[i] && /^\d+$/.test(v))
    )
      return null;
    main = prizes.slice(0, count).map((v) => Number(v.slice(-2)));
  }
  if (
    !Array.isArray(main) ||
    main.length !== count ||
    !main.every((n) => Number.isInteger(n) && n >= 0 && n <= 99)
  )
    return null;
  return { date, id, main, special: [], ...(prizes ? { prizes } : {}) };
}

export function manualXsmb(game, date, text) {
  const values = text.trim().split(/[\s,;]+/);
  if (values.length !== (game.id === 'xsmbLo' ? 27 : 1)) return null;
  if (values.every((v, i) => v.length === widths[i] && /^\d+$/.test(v))) {
    if (values.length === 27) return normalizeXsmb(game, { prizes: values }, date, 'manual');
  } else if (!values.every((v) => /^\d{2}$/.test(v))) return null;
  return normalizeXsmb(game, { main: values.map((v) => Number(v.slice(-2))) }, date, 'manual');
}

export async function downloadXsmb(fetchText, date, window = xsmbWindow()) {
  let best;
  for (const source of XSMB_SOURCES) {
    try {
      const text = await fetchText(
        'https://raw.githubusercontent.com/' + source + '/main/data/xsmb.csv',
      );
      const rows = xsmbRows(text, window);
      if (!rows.length) continue;
      const latestDate = rows.reduce((latest, r) => (r.date > latest ? r.date : latest), '');
      const candidate = { rows, source, latestDate };
      if (date && rows.some((r) => r.date === date)) return candidate;
      if (!best || latestDate > best.latestDate) best = candidate;
      if (!date && latestDate === window.end) break;
    } catch (error) {
      // Network failure or changed schema: try the independent CSV endpoint.
    }
  }
  if (!best) throw new Error('Không tải được kết quả XSMB');
  return best;
}
