// Tải dữ liệu lịch sử từ GitHub và lưu cục bộ để dùng offline
import { XSMB_SEED } from './xsmbSeed';
import { downloadXsmb, xsmbRows, xsmbWindow, inWindow } from './xsmb';
import { DATA_BASE_URL, GAMES, GAME_LIST, STORAGE_KEYS } from '../constants';
import { getJSON, setJSON, getString, setString } from '../storage/storage';
import { parseGameData, mergeDraws, normalizeDraw } from './parser';
import { getMinhChinhResult } from './minhchinh';

async function fetchText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(url, { headers: { Accept: 'text/plain, text/csv' }, signal:controller.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// Cập nhật dữ liệu cho 1 giải theo kiểu TĂNG DẦN: chỉ thêm những kỳ còn thiếu,
// giữ nguyên dữ liệu đã có (kể cả kỳ lấy từ minhchinh.com). Trả về số kỳ mới thêm.
let archive;
function seedRows() {
  if (!archive) archive = xsmbRows(XSMB_SEED,{start:'2005-01-01',end:'9999-12-31'});
  return archive;
}

// Keep the bundled archive out of Android AsyncStorage's single-row limit.
export function localDraws(gameId, draws) {
  if (GAMES[gameId].type !== 'xsmb') return draws;
  const base = new Map(seedRows().map(d=>[d.date,d.prizes]));
  return draws.filter(d => !d.prizes || !base.has(d.date) ||
    d.prizes.some((v,i)=>v!==base.get(d.date)[i]));
}

export async function updateGame(gameId, shared) {
  if (GAMES[gameId].type === 'xsmb') {
    const {rows}=await (shared || downloadXsmb(fetchText));
    const previous=await getDraws(gameId);
    const next=mergeDraws(gameId,[...rows,...previous]);
    if (!await setJSON(STORAGE_KEYS.draws(gameId),localDraws(gameId,next))) throw new Error('Không lưu được lịch sử XSMB');
    return next.length - previous.length;
  }
  const game = GAMES[gameId];
  const url = `${DATA_BASE_URL}/${game.file}`;
  const text = await fetchText(url);
  const fresh = parseGameData(gameId, text);
  if (fresh.length === 0) throw new Error('Không phân tích được dữ liệu');
  const existing = (await getJSON(STORAGE_KEYS.draws(gameId), [])) || [];
  const previous = mergeDraws(gameId,existing);
  const merged = mergeDraws(gameId,[...previous,...fresh]);
  const added = Math.max(0,merged.length - previous.length);
  await setJSON(STORAGE_KEYS.draws(gameId), merged);
  return added;
}

// Cập nhật toàn bộ các giải. onProgress(gameName, status)
export async function updateAllGames(onProgress) {
  const results = {};
  let xsmb;
  for (const game of GAME_LIST) {
    try {
      onProgress && onProgress(game.name, 'loading');
      if (game.type === 'xsmb' && !xsmb) xsmb = downloadXsmb(fetchText);
      const count = await updateGame(game.id,xsmb);
      results[game.id] = { ok: true, count };
      onProgress && onProgress(game.name, 'done', count);
    } catch (e) {
      results[game.id] = { ok: false, error: e?.message || 'Lỗi' };
      onProgress && onProgress(game.name, 'error', e?.message);
    }
  }
  const anyOk = Object.values(results).some((r) => r.ok);
  if (anyOk) {
    await setString(STORAGE_KEYS.lastUpdate, new Date().toISOString());
  }
  return results;
}

export async function getDraws(gameId) {
  const saved = (await getJSON(STORAGE_KEYS.draws(gameId), [])) || [];
  if (GAMES[gameId].type !== 'xsmb') return mergeDraws(gameId,saved);
  const window = xsmbWindow();
  return mergeDraws(gameId,[...seedRows().filter(d=>inWindow(d.date,window)),...saved.filter(d=>inWindow(d.date,window))]);
}

// Công cụ quét kết quả thực tế trên mạng theo ngày quay thưởng.
// Tải dữ liệu mới nhất của giải, lưu cache, rồi:
//  - tìm kỳ trùng đúng ngày đã chọn (found)
//  - nếu không có, tìm kỳ có ngày GẦN NHẤT với ngày đã chọn (nearest)
// Trả về { found, nearest, exactMatch, total, latestDate, earliestDate }
export async function fetchResultByDate(gameId, dateISO, hour) {
  const game = GAMES[gameId];
  const url = `${DATA_BASE_URL}/${game.file}`;
  const text = await fetchText(url);
  const draws = parseGameData(gameId, text);
  const target = new Date(dateISO + 'T00:00:00').getTime();
  let found = null;
  let nearest = null;
  let bestDiff = Infinity;
  for (const d of draws) {
    if (d.date === dateISO && (gameId !== 'loto535' || d.hour === hour)) found = d;
    const t = new Date(d.date + 'T00:00:00').getTime();
    if (!isNaN(t)) {
      const diff = Math.abs(t - target);
      // dùng <= để khi cách đều thì ưu tiên kỳ MỚI HƠN (draws đã xếp tăng dần)
      if (diff <= bestDiff) {
        bestDiff = diff;
        nearest = d;
      }
    }
  }
  return {
    found,
    extras: [],
    nearest,
    exactMatch: !!found,
    total: draws.length,
    latestDate: draws.length ? draws[draws.length - 1].date : null,
    earliestDate: draws.length ? draws[0].date : null,
  };
}

// Khóa nhận dạng 1 kỳ theo nội dung (ngày + bộ số) -> Lotto 2 kỳ/ngày vẫn giữ cả hai
export async function findResultByDate(gameId, dateISO, hour) {
  if (gameId === 'loto535' && ![13,21].includes(hour)) throw new Error('Chọn kỳ 13h hoặc 21h');
  if (GAMES[gameId].type === 'xsmb') {
    if (!inWindow(dateISO,xsmbWindow())) return {found:null,note:'Chọn ngày từ năm 2005 đến hôm nay.'};
    let note;
    try {
      const {rows,source}=await downloadXsmb(fetchText,dateISO);
      const found=normalizeDraw(GAMES[gameId],rows.find(d=>d.date===dateISO));
      if (found) return {found,source,extras:[]};
    } catch (e) { note=e.message; }
    const local=await getDraws(gameId);
    return {found:local.find(d=>d.date===dateISO),source:'Dữ liệu trên máy',extras:[],note,
      latestDate:local[local.length-1]?.date};
  }
  let latestDate = null;
  let note = null; // thông tin gỡ lỗi khi không tìm thấy (hiện cho người dùng)
  // 1) Nguồn ưu tiên: minhchinh.com
  try {
    const mc = await getMinhChinhResult(gameId, dateISO, hour);
    if (mc) {
      latestDate = mc.latestDate || latestDate;
      if (mc.error) note = mc.error;
      const found = normalizeDraw(GAMES[gameId],mc.found);
      if (found && found.date === dateISO && (gameId !== 'loto535' || found.hour === hour) && (!found.all || found.all.length === 20)) {
        const extras = mergeDraws(gameId,mc.extras || []).filter(d => d.date === dateISO);
        return { found, extras, source: 'minhchinh.com', latestDate };
      }
    }
  } catch (e) {
    note = 'minhchinh: ' + (e && e.message ? e.message : e);
  }
  // 2) Dự phòng: dữ liệu GitHub (vietlott-data)
  try {
    const gh = await fetchResultByDate(gameId, dateISO, hour);
    if (!latestDate) latestDate = gh.latestDate || null;
    if (gh.found) {
      return { found: gh.found, extras: gh.extras, source: 'vietlott-data', latestDate };
    }
    return { found: null, extras: [], source: null, latestDate, note };
  } catch (e) {
    return { found: null, extras: [], source: null, latestDate, note };
  }
}

export async function getLastUpdate() {
  return await getString(STORAGE_KEYS.lastUpdate, null);
}

export async function hasAnyData() {
  for (const game of GAME_LIST) {
    const d = await getJSON(STORAGE_KEYS.draws(game.id), []);
    if (d && d.length > 0) return true;
  }
  return false;
}
