import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Card, AppText, Button } from './ui';
import { MODEL_META } from '../constants';
import { startBacktest } from '../models/backtest';

export default function BacktestCard({ game, draws }) {
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!running) return;
    let timer;
    try {
      const step = startBacktest(game.id, draws);
      function advance() {
        try {
          const next = step();
          setResult(next);
          if (next.done) setRunning(false);
          else timer = setTimeout(advance, 0);
        } catch (e) {
          setError(e.message);
          setRunning(false);
        }
      }
      timer = setTimeout(advance, 0);
    } catch (e) {
      setError(e.message);
      setRunning(false);
    }
    return () => clearTimeout(timer);
  }, [game, draws, running]);

  return (
    <Card style={{ marginTop: 16 }}>
      <AppText weight="800" size={18}>
        Kiểm chứng trên lịch sử
      </AppText>
      <AppText muted size={13} style={{ marginVertical: 10 }}>
        Tối đa 100 kỳ gần nhất • 100 lượt mô phỏng mỗi kỳ • seed 42. Mỗi lần chỉ dùng dữ liệu trước kỳ
        quay.
      </AppText>
      <Button
        title={
          running ? 'Dừng · ' + (result?.count || 0) + '/' + (result?.total || '…') : 'Chạy backtest'
        }
        disabled={!running && draws.length < 51}
        onPress={() => {
          setError('');
          setResult(null);
          setRunning(!running);
        }}
      />
      {draws.length < 51 && <AppText muted>Cần ít nhất 51 kỳ. Hãy cập nhật dữ liệu.</AppText>}
      {!!error && <AppText>{error}</AppText>}
      {result?.done && (
        <>
          <AppText weight="700" style={{ marginVertical: 12 }}>
            {result.count} kỳ · {result.from} → {result.to}
          </AppText>
          {[{ model: '', mean: 'Khớp/kỳ', delta: 'So với NN' }, ...result.rows].map((row) => (
            <View key={row.model} style={{ flexDirection: 'row', paddingVertical: 6 }}>
              <AppText size={13} weight="700" style={{ flex: 1 }}>
                {MODEL_META[row.model]?.name || 'Mô hình'}
              </AppText>
              <AppText size={13} style={{ width: 76, textAlign: 'right' }}>
                {row.model ? row.mean.toFixed(3) : row.mean}
              </AppText>
              <AppText size={13} style={{ width: 84, textAlign: 'right' }}>
                {row.model ? (row.delta > 0 ? '+' : '') + row.delta.toFixed(3) : row.delta}
              </AppText>
            </View>
          ))}
          <AppText muted size={12} style={{ marginTop: 8 }}>
            NN = ngẫu nhiên. Kỳ vọng lý thuyết {result.expected.toFixed(3)} số khớp/kỳ. Chênh lệch trong
            mẫu không chứng minh lợi thế dự đoán.
          </AppText>
        </>
      )}
    </Card>
  );
}
