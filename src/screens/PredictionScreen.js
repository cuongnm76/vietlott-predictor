import React, { useState, useLayoutEffect } from 'react';
import { View, ScrollView, Text, Alert } from 'react-native';
import { useApp } from '../context/AppContext';
import { GAMES, MODEL_META } from '../constants';
import { Card, AppText, Button, Pill, SectionTitle, Divider } from '../components/ui';
import { NumberRow } from '../components/NumberBall';
import { pct } from '../utils';

export default function PredictionScreen({ route, navigation }) {
  const { gameId } = route.params;
  const game = GAMES[gameId];
  const { theme, settings, makeAllPredictions, savePredictions, drawsByGame, modelStats } = useApp();
  const [results, setResults] = useState(null);
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ title: game.name });
  }, [navigation, game]);

  const drawCount = (drawsByGame[gameId] || []).length;

  // Commit only final rows once the results screen has rendered.
  const committed = React.useRef(null);
  React.useEffect(() => {
    if (!results || committed.current === results) return;
    committed.current = results;
    savePredictions(results).catch(error => {
      setResults(null);
      Alert.alert('Không thể lưu dự đoán', error.message);
    }).finally(() => setSaving(false));
  }, [results,savePredictions]);

  const generate = () => {
    if (saving) return;
    setSaving(true);
    try {
      setResults(makeAllPredictions(gameId));
    } catch (error) {
      setSaving(false);
      Alert.alert('Không thể tạo dự đoán',error.message);
    }
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
    >
      <Card style={{ borderLeftWidth: 5, borderLeftColor: game.color }}>
        <AppText weight="800" size={18}>
          {game.name}
        </AppText>
        <AppText muted size={12} style={{ marginTop: 2 }}>
          {game.desc} • {drawCount} kỳ dữ liệu
        </AppText>
        {drawCount === 0 ? (
          <View style={{ backgroundColor: theme.warning + '22', borderRadius: 10, padding: 10, marginTop: 10 }}>
            <AppText size={12} color={theme.warning}>
              Chưa có dữ liệu lịch sử. Hãy bấm "Cập nhật dữ liệu" ở Trang chủ để phân tích lịch sử.
            </AppText>
          </View>
        ) : null}
      </Card>

      <Button
        title={saving ? 'Đang tạo…' : '🎲 Tạo dự đoán mới'}
        onPress={generate}
        loading={saving}
      />

      {results ? (
        <>
          <AppText muted size={11} style={{ textAlign: 'center', marginTop: 14, marginBottom: 4 }}>
            {saving ? 'Đang lưu 7 bộ số…' : '✓ Đã lưu 7 bộ số. Lần nhập kết quả tới sẽ chấm đúng 7 bộ này.'}
          </AppText>
          {results.map((p) => (
            <Card key={p.id} style={{ marginTop: 12, ...(p.sourceSets ? { borderLeftWidth: 4, borderLeftColor: game.color } : {}) }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <Pill label={p.modelName} color={game.color} />
                <AppText weight="700" color={game.color}>Đồng thuận {pct(p.consensus)}</AppText>
              </View>
              <View style={{ alignItems: 'center', paddingVertical: 4 }}>
                <NumberRow
                  numbers={p.numbers}
                  special={p.special}
                  digit3={game.type === 'digit3'}
                  size={42}
                />
              </View>
              {game.special ? (
                <AppText muted size={11} style={{ textAlign: 'center', marginTop: 4 }}>
                  🟧 {game.special.label}
                </AppText>
              ) : null}
              {p.sourceSets ? (
                <View style={{marginTop: 10}}>
                  <AppText muted size={12}>Số lần xuất hiện trong {p.sourceSets} bộ, gồm {p.sourceSets - 6} bộ mô phỏng và 6 bộ cuối.</AppText>
                  <AppText weight="700" size={13} style={{marginTop:6}}>
                    {p.numbers.map((x,i) => String(x).padStart(2,'0') + ' × ' + p.counts[i]).join('   ·   ')}
                  </AppText>
                  {p.special.length > 0 && <AppText size={13}>Đặc biệt {p.special[0]} × {p.specialCounts[0]}</AppText>}
                </View>
              ) : null}
              {p.sims ? (
                <AppText muted size={11} style={{ textAlign: 'center', marginTop: 8 }}>
                  🔁 {p.sims} lần mô phỏng • không biểu thị xác suất trúng
                </AppText>
              ) : null}
            </Card>
          ))}
        </>
      ) : (
        <AppText muted size={12} style={{ marginTop: 14, textAlign: 'center' }}>
          Tạo 6 bộ theo từng mô hình và 1 bộ Tổng hợp dự đoán. Cả 7 bộ được lưu vào Lịch sử.
        </AppText>
      )}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
        <Button
          title="📜 Lịch sử"
          variant="outline"
          style={{ flex: 1 }}
          onPress={() => navigation.navigate('History')}
        />
        <Button
          disabled={saving} title="✍️ Nhập kết quả"
          variant="outline"
          style={{ flex: 1 }}
          onPress={() => navigation.navigate('ResultInput', { gameId })}
        />
      </View>
    </ScrollView>
  );
}
