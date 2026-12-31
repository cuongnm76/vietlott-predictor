import { nextLotoDraw, beforeLotoTarget } from '../data/loto';
import { readPredictions, predictionEntries } from '../storage/predictions';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { migrateStorage } from '../storage/migrate';
import { mergeDraws, normalizeDraw } from '../data/parser';
import { compareResult, learnDisplayed } from '../models/compare';
import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import { Appearance, Alert } from 'react-native';
import { DEFAULT_PARAMS, STORAGE_KEYS, GAMES, SIM_RANGE } from '../constants';
import { getTheme } from '../theme';
import { getJSON, setJSON, getString } from '../storage/storage';
import { localDraws, updateAllGames, getDraws, getLastUpdate, findResultByDate } from '../data/dataService';
import { predictBatch } from '../models/predict';


const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const DEFAULT_SETTINGS = {
  themeMode: 'system', // 'system' | 'light' | 'dark'
  defaultModel: 'adaptive',
  simulations: SIM_RANGE.default, // số lần mô phỏng mỗi dự đoán
  params: JSON.parse(JSON.stringify(DEFAULT_PARAMS)),
};

let _pid = 0;
function newId() {
  _pid += 1;
  return `${Date.now()}_${_pid}`;
}

export function AppProvider({ children }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [predictions, setPredictions] = useState([]);
  const learningRate = settings.params.adaptive?.learningRate ?? 0.3;
  const modelStats = useMemo(() => learnDisplayed(predictions,learningRate), [predictions,learningRate]);
  const [drawsByGame, setDrawsByGame] = useState({});
  const [lastUpdate, setLastUpdate] = useState(null);
  const [systemScheme, setSystemScheme] = useState(Appearance.getColorScheme());

  // Tải dữ liệu lưu trữ khi khởi động
  useEffect(() => {
    async function initialize() {
      await migrateStorage(AsyncStorage);
      const s = await getJSON(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
      const merged = {
        ...DEFAULT_SETTINGS,
        ...s,
        params: { ...DEFAULT_PARAMS, ...(s?.params || {}) },
      };
      setSettings(merged);
      setPredictions(await readPredictions(AsyncStorage));

      const draws = {};
      for (const id of Object.keys(GAMES)) {
        draws[id] = await getDraws(id);
      }
      setDrawsByGame(draws);
      setLastUpdate(await getLastUpdate());
      setReady(true);
    }
    function start() {
      initialize().catch(() => Alert.alert("Không thể tải dữ liệu",
        "Hãy kiểm tra dung lượng trống. Không gỡ ứng dụng hoặc xóa dữ liệu.",
        [{ text: "Thử lại", onPress: start }], { cancelable: false }));
    }
    start();
    const sub = Appearance.addChangeListener(({ colorScheme }) => setSystemScheme(colorScheme));
    return () => sub.remove();
  }, []);

  const theme = useMemo(
    () => getTheme(settings.themeMode, systemScheme),
    [settings.themeMode, systemScheme]
  );

  const persistSettings = useCallback(async (next) => {
    setSettings(next);
    await setJSON(STORAGE_KEYS.settings, next);
  }, []);

  const updateSettings = useCallback(
    (patch) => persistSettings({ ...settings, ...patch }),
    [settings, persistSettings]
  );

  const updateParam = useCallback(
    (modelId, key, value) => {
      const next = {
        ...settings,
        params: {
          ...settings.params,
          [modelId]: { ...settings.params[modelId], [key]: value },
        },
      };
      persistSettings(next);
    },
    [settings, persistSettings]
  );

  const resetParams = useCallback(() => {
    persistSettings({ ...settings, params: JSON.parse(JSON.stringify(DEFAULT_PARAMS)) });
  }, [settings, persistSettings]);

  // Xóa toàn bộ dữ liệu học của AI (thống kê + tham số đã tinh chỉnh)
  const resetLearning = useCallback(async () => {
    const next = predictions.map(p => p.result ? {...p,excluded:true} : p);
    await AsyncStorage.multiSet([...predictionEntries(next,predictions.length),[STORAGE_KEYS.modelStats,'{}']]);
    setPredictions(next);
  }, [predictions]);

  // Cập nhật dữ liệu từ GitHub
  const refreshData = useCallback(async (onProgress) => {
    const results = await updateAllGames(onProgress);
    const draws = {};
    for (const id of Object.keys(GAMES)) draws[id] = await getDraws(id);
    setDrawsByGame(draws);
    setLastUpdate(await getLastUpdate());
    return results;
  }, []);

  // Tạo dự đoán cho TẤT CẢ 6 mô hình và bộ tổng hợp từ cùng các lượt mô phỏng
  const makeAllPredictions = useCallback(
    (gameId) => {
      const draws = drawsByGame[gameId] || [];
      const batch = Date.now();
      const target = gameId === 'loto535' ? nextLotoDraw(batch) : undefined;
      const n = settings.simulations || SIM_RANGE.default;
      const history = target ? draws.filter(d => beforeLotoTarget(d,target)) : draws;
      const rows = predictBatch(gameId,history,settings.params,modelStats[gameId],n);
      return rows.map(pred => ({...pred,id:newId(),batch,...(target ? {target} : {}),batchSize:rows.length}));
    },
    [drawsByGame, modelStats, settings]
  );

  // Lưu nhiều dự đoán cùng lúc
  const savePredictions = useCallback(
    async (list) => {
      const items = list.map((p) => ({ ...p, id: p.id || newId(), saved: true, displayed: true }));
      const next = [...items, ...predictions];
      await AsyncStorage.multiSet(predictionEntries(next,predictions.length));
      setPredictions(next);
      return items;
    },
    [predictions]
  );

  const deletePrediction = useCallback(
    async (id) => {
      const next = predictions.filter((p) => p.id !== id);
      try {
        await AsyncStorage.multiSet(predictionEntries(next,predictions.length));
        setPredictions(next);
      } catch (error) {
        Alert.alert('Không thể xóa dự đoán',error.message);
      }
    },
    [predictions]
  );

  // Nhập kết quả thực tế: lưu vào dữ liệu, đánh giá dự đoán, AI tự học
  const inputResult = useCallback(
    async (gameId, actualDraw, replace = false) => {
      // 1) thêm vào dữ liệu lịch sử (để mô hình học) — giữ cả kỳ khác cùng ngày (Lotto 13h & 21h)
      actualDraw = normalizeDraw(GAMES[gameId],actualDraw);
      if (!actualDraw) throw new Error('Kết quả không hợp lệ');
      const draws = mergeDraws(gameId,[...await getDraws(gameId),actualDraw]);
      const result = compareResult(gameId,actualDraw,predictions,learningRate,replace);
      if (result.needsConfirmation) return result;
      await AsyncStorage.multiSet([
        [STORAGE_KEYS.draws(gameId), JSON.stringify(localDraws(gameId,draws))],
        ...predictionEntries(result.predictions,predictions.length),
        [STORAGE_KEYS.modelStats, JSON.stringify(result.stats)],
      ]);
      setDrawsByGame(prev => ({...prev,[gameId]:draws}));
      setPredictions(result.predictions);
      return result;
    },
    [predictions, learningRate]
  );

  const searchResultOnline = findResultByDate;

  const value = {
    ready,
    theme,
    settings,
    predictions,
    modelStats,
    drawsByGame,
    lastUpdate,
    updateSettings,
    updateParam,
    resetParams,
    resetLearning,
    refreshData,
    makeAllPredictions,
    savePredictions,
    deletePrediction,
    inputResult,
    searchResultOnline,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
