import { lotoLabel } from '../data/loto';
import React, { useState, useLayoutEffect } from 'react';
import { View, ScrollView, Text, Alert } from 'react-native';
import { useApp } from '../context/AppContext';
import { GAMES, MODEL_META } from '../constants';
import { Card, AppText, Button, Pill, SectionTitle, Divider } from '../components/ui';
import { NumberRow } from '../components/NumberBall';
import { pct } from '../utils';

function AggregateDetails({ row }) {
  const describe = (value, votes, simulated) =>
    String(value).padStart(2,'0') + (votes >= 2
      ? ' (' + votes + '/' + row.sourceSets + ' bộ)'
      : ' (' + simulated + '/' + row.simulationSets + ' mô phỏng)');
  const group = repeated => row.numbers.map((x,i) => (row.counts[i] >= 2) === repeated
    ? describe(x,row.counts[i],row.simulationCounts[i]) : null).filter(Boolean).join(' · ');
  const priority = group(true);
  const supplement = group(false);
  return (
    <View style={{marginTop:10,gap:6}}>
      {!!priority && <AppText size={13}>Ưu tiên từ 6 bộ hiển thị — {priority}</AppText>}
      {!!supplement && <AppText size={13}>Bổ sung từ mô phỏng — {supplement}</AppText>}
      {row.special.length > 0 && <AppText size={13}>Đặc biệt — {describe(row.special[0],row.specialCounts[0],row.specialSimulationCounts[0])}</AppText>}
    </View>
  );
}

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
        {game.type === 'xsmb' && <AppText muted size={13} style={{marginTop:8}}>
          Phân tích 9 khung từ 7 ngày đến toàn bộ lịch sử. AI cá nhân dùng 30, 90, 180 ngày và toàn bộ lượt đã chấm. Mỗi phương pháp chọn 1 số từ 00 đến 99. {gameId === 'xsmbLo' ? 'Một số xuất hiện nhiều lần vẫn tính là một lượt khớp.' : 'Chỉ đối chiếu với giải đặc biệt.'}
        </AppText>}
        {gameId === 'loto535' && (
          <AppText weight="700" color={game.color} style={{marginTop:8}}>
            {results ? 'Đã dự đoán kỳ ' + lotoLabel(results[0].target) : 'Trước 13h → kỳ 13h · Từ 13h → kỳ 21h · Từ 21h → 13h ngày mai'} (giờ Việt Nam)
          </AppText>
        )}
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
                <AppText weight="700" color={game.color}>{p.sourceSets ? 'Đồng thuận 6 bộ' : 'Đồng thuận'} {pct(p.consensus)}</AppText>
              </View>
              {p.windowWeights && <AppText size={12} muted>
                Kiểm chứng {p.validationCount} kỳ • Trọng số từng khung{'\n'}
                {p.windowWeights.map((w,i)=>['7 ngày','30 ngày','90 ngày','180 ngày','1 năm','2 năm','5 năm','10 năm','Tất cả'][i]+' '+(100*w).toFixed(1)+'%').join(' · ')}
              </AppText>}
              <View style={{ alignItems: 'center', paddingVertical: 4 }}>
                <NumberRow twoDigit={game.type === 'xsmb'}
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
              {p.sourceSets ? <AggregateDetails row={p} /> : null}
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
