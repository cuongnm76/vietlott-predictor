import { STORAGE_KEYS } from '../constants';

// Keep each Android SQLite row well below the CursorWindow size.
const key = STORAGE_KEYS.predictions;
const part = (i) => key + ':part:' + i;
const pageSize = 100;

export function readPredictions(store) {
  return store.getItem(key).then(async (raw) => {
    if (raw == null) return [];
    const header = JSON.parse(raw);
    if (Array.isArray(header)) return header; // v1 through v2.0.1
    if (header.format !== 'pages-v1' || !Number.isSafeInteger(header.count) || header.count < 0)
      throw new Error('Dữ liệu lịch sử không hợp lệ');
    const rows = [];
    for (let i = 0; rows.length < header.count; i++) {
      const page = JSON.parse(await store.getItem(part(i)));
      if (!Array.isArray(page) || page.length !== Math.min(pageSize, header.count - rows.length))
        throw new Error('Thiếu dữ liệu lịch sử');
      rows.push(...page);
    }
    return rows;
  });
}

export function predictionEntries(rows, previousCount) {
  const entries = [[key, JSON.stringify({ format: 'pages-v1', count: rows.length })]];
  for (let i = 0; i < Math.max(rows.length, previousCount); i += pageSize) {
    entries.push([part(i / pageSize), JSON.stringify(rows.slice(i, i + pageSize))]);
  }
  return entries;
}
