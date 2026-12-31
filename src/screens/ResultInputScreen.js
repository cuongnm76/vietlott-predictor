import { manualXsmb, xsmbWindow, inWindow } from '../data/xsmb';
import { nextLotoDraw, lotoLabel, lotoTarget, sameSlot } from '../data/loto';
import { drawKey, latestBatch, vietnamDay } from '../models/compare';
import { parseQuick } from '../data/parser';
import React, { useState, useLayoutEffect } from 'react';
import { View, ScrollView, TextInput, TouchableOpacity, Text, Platform, Alert } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useApp } from '../context/AppContext';
import { GAMES } from '../constants';
import { Card, AppText, Button, SectionTitle, Divider, Pill } from '../components/ui';
import { NumberRow } from '../components/NumberBall';
import { formatDateVN, formatDateTimeVN, toISODate } from '../utils';

// Cấu trúc giải cho Max 3D / Max 3D Pro (nhập/lưu toàn bộ)
const PRIZE_INPUTS = [
  { key: 'special', label: 'Đặc biệt', count: 2 },
  { key: 'first', label: 'Giải nhất', count: 4 },
  { key: 'second', label: 'Giải nhì', count: 6 },
  { key: 'third', label: 'Giải ba', count: 8 },
];

function Stepper({ value, onChange, min, max, theme }) {
  const set = (v) => {
    let n = parseInt(v, 10);
    if (isNaN(n)) n = min;
    n = Math.max(min, Math.min(max, n));
    onChange(n);
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', margin: 4 }}>
      <TouchableOpacity
        onPress={() => onChange(Math.max(min, value - 1))}
        style={{ width: 30, height: 38, borderRadius: 8, backgroundColor: theme.cardAlt, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ color: theme.text, fontSize: 18, fontWeight: '800' }}>−</Text>
      </TouchableOpacity>
      <TextInput
        value={value == null ? '' : String(value)}
        onChangeText={set}
        keyboardType="number-pad"
        style={{
          width: 44,
          height: 38,
          textAlign: 'center',
          color: theme.text,
          fontWeight: '800',
          fontSize: 16,
          backgroundColor: theme.card,
          borderWidth: 1,
          borderColor: theme.border,
          marginHorizontal: 2,
          borderRadius: 8,
        }}
      />
      <TouchableOpacity
        onPress={() => onChange(Math.min(max, value + 1))}
        style={{ width: 30, height: 38, borderRadius: 8, backgroundColor: theme.cardAlt, alignItems: 'center', justifyContent: 'center' }}
      >
        <Text style={{ color: theme.text, fontSize: 18, fontWeight: '800' }}>+</Text>
      </TouchableOpacity>
    </View>
  );
}

export default function ResultInputScreen({ route, navigation }) {
  const { gameId } = route.params;
  const game = GAMES[gameId];
  const { theme, inputResult, searchResultOnline, predictions } = useApp();

  const isMb = game.type === 'xsmb';
  const lo = gameId === 'xsmbLo';
  const [mbText,setMbText] = useState('');
  const isLoto = gameId === 'loto535';
  const [initial] = useState(() => isLoto
    ? lotoTarget(latestBatch(gameId,predictions)[0]) || nextLotoDraw()
    : null);
  const [date, setDate] = useState(() => new Date((initial?.date || vietnamDay()) + 'T12:00:00'));
  const [hour, setHour] = useState(initial?.hour);
  const slot = {date:toISODate(date),hour};
  const latest = latestBatch(gameId,predictions,slot);
  const [showPicker, setShowPicker] = useState(false);
  const [searching, setSearching] = useState(false);
  const [main, setMain] = useState(
    isLoto ? Array(5).fill(null) : game.type === 'standard' ? Array.from({ length: game.mainCount }, (_, i) => i + game.mainMin) : []
  );
  const [special, setSpecial] = useState(isLoto ? [null] : game.special ? [game.special.min] : []);
  const [prize3d, setPrize3d] = useState({ special: '', first: '', second: '', third: '' });
  const [comparison, setComparison] = useState(null);
  const [lookup, setLookup] = useState(null);
  const [saving, setSaving] = useState(false);
  const lock = React.useRef(false);
  const [quick, setQuick] = useState('');

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Nhập kết quả • ' + game.name });
  }, [navigation, game]);

  const clearSlot = () => {
    setLookup(null);
    setMbText('');
    setComparison(null);
    setQuick('');
    setMain(prev => prev.map(() => null));
    setSpecial(prev => prev.map(() => null));
    setPrize3d({ special: '', first: '', second: '', third: '' });
  };

  const onDateChange = (event, selected) => {
    setShowPicker(Platform.OS === 'ios');
    if (selected && event?.type !== 'dismissed' && toISODate(selected)!==toISODate(date)) {
      setDate(selected);
      clearSlot();
    }
  };

  const buildActual = () => {
    const iso = toISODate(date);
    if (isMb) {
      if (!inWindow(iso,xsmbWindow())) {
        Alert.alert('Chọn ngày từ năm 2005 đến hôm nay');
        return null;
      }
      const parsed=manualXsmb(game,iso,mbText);
      if (!parsed) Alert.alert('Kết quả không hợp lệ',lo ?
        'Cần 27 kết quả đầy đủ hoặc 27 cặp hai chữ số, cách nhau bằng khoảng trắng hoặc dấu phẩy.' :
        'Nhập 5 chữ số giải đặc biệt hoặc 2 số cuối.');
      return parsed;
    }
    if (game.type === 'digit3') {
      const prizes = {};
      const all = [];
      for (const spec of PRIZE_INPUTS) {
        const raw = prize3d[spec.key].replace(/ /g,'');
        if (raw.length !== spec.count * 3) {
          Alert.alert(spec.label, 'Cần đủ ' + spec.count + ' bộ ba chữ số.');
          return null;
        }
        const nums = raw.match(/\d{3}/g);
        if (nums.length) {
          prizes[spec.key] = nums;
          all.push(...nums);
        }
      }
      const special = prizes.special || [];
      if (special.length < game.sets) {
        Alert.alert('Thiếu giải Đặc biệt', `Hãy nhập ${game.sets} số (mỗi số 3 chữ số) cho giải Đặc biệt.`);
        return null;
      }
      const digits = all.join('').split('').map((c) => parseInt(c, 10));
      return { date: iso, id: 'manual', special: special.slice(0, game.sets), all, digits, prizes };
    }
    // standard
    if (main.some(n => n == null) || special.some(n => n == null) || main.length !== game.mainCount || (game.special && special.length !== game.special.count)) {
      Alert.alert('Vui lòng chọn đủ số');
      return null;
    }
    const uniq = new Set(main);
    if (uniq.size !== main.length) {
      Alert.alert('Số trùng', 'Các số chính không được trùng nhau.');
      return null;
    }
    return { date: iso, id: 'manual', hour, main: [...main].sort((a, b) => a - b), special };
  };

  const previewMb = isMb ? manualXsmb(game,toISODate(date),mbText) : null;
  const onSave = async (replace = false) => {
    const actual = buildActual();
    if (!actual) return;
    if (lock.current || searching) return;
    lock.current = true;
    setSaving(true);
    try {
      const selected = [lookup?.found, ...(lookup?.extras || [])].filter(Boolean)
        .find(d => drawKey(d) === drawKey(actual));
      const result = await inputResult(gameId,selected || actual,replace);
      if (result.needsConfirmation) {
        Alert.alert('Thay kết quả đã chấm?',
          latest.length + ' bộ gần nhất đã ghép với kết quả ngày ' + (isLoto ? lotoLabel(result.previous) : formatDateVN(result.previous.date)) +
          '. Thay kết quả sẽ tính lại AI. Hãy kiểm tra lại ngày và kỳ trước khi thay.',
          [{text:'Hủy',style:'cancel'},{text:'Thay kết quả',onPress:() => onSave(true)}]);
        return;
      }
      const { evaluatedCount, related, stats } = result;
      const steps = stats[gameId]?.adaptive?.learningSteps || 0;
      setComparison({actual,evaluatedCount,related,steps,samples:stats[gameId]?.adaptive?.samples || 0});
      Alert.alert('Đã lưu kết quả', evaluatedCount
        ? 'Đã chấm ' + evaluatedCount + ' dự đoán và cập nhật trọng số Thích ứng (AI).'
        : related.length ? 'Chỉ đối chiếu. Không có dữ liệu mới để AI học.' : 'Chưa có dự đoán phù hợp cho kỳ này.');
    } catch (error) {
      Alert.alert('Không thể lưu', error.message);
    } finally {
      setSaving(false);
      lock.current = false;
    }
  };

  // Điền kết quả vào ô nhập theo thứ tự GIẢM DẦN (lớn -> bé) cho ngày đã chọn
  const fillFromDraw = (draw) => {
    if (draw.date !== slot.date || (isLoto && !sameSlot(draw,slot))) return;
    if (isMb) {
      const values = draw.prizes ? draw.prizes.slice(0,lo?27:1) : draw.main.map(n=>String(n).padStart(2,'0'));
      setMbText(values.join(' '));
      return;
    }
    if (game.type === 'digit3') {
      const pr = draw.prizes || {};
      const toText = (arr) => (arr || []).map((s) => String(s).padStart(3, '0')).join(' ');
      setPrize3d({
        special: toText(pr.special && pr.special.length ? pr.special : draw.special),
        first: toText(pr.first),
        second: toText(pr.second),
        third: toText(pr.third),
      });
    } else {
      setMain([...(draw.main || [])].sort((a, b) => b - a));
      setSpecial(draw.special || []);
    }
  };

  // Nhập nhanh: tách các số trong chuỗi rồi tự điền vào ô (giảm dần)
  const applyQuick = () => {
    const parsed = parseQuick(game,toISODate(date),quick);
    if (!parsed || parsed.bonus != null) {
      Alert.alert('Bộ số không hợp lệ', 'Nhập đúng ' + game.mainCount + ' số chính khác nhau' +
        (game.special ? ' và một số đặc biệt từ 1 đến 12.' : '.'));
      return;
    }
    setComparison(null);
    setMain([...parsed.main].reverse());
    setSpecial(parsed.special);
    setQuick('');
  };

  // Công cụ quét: tự tìm kết quả trên mạng theo ngày đã chọn
  const onSearchOnline = async () => {
    setSearching(true);
    try {
      const iso = toISODate(date);
      const info = await searchResultOnline(gameId, iso, hour);
      if (info?.found?.date === iso && (!isLoto || sameSlot(info.found,slot))) {
        setLookup(info);
        setComparison(null);
        fillFromDraw(info.found);
      } else {
        Alert.alert(
          'Không có kết quả',
          `Không tìm thấy kết quả ${isLoto ? lotoLabel(slot) : formatDateVN(date)}${
            info && info.latestDate ? ` (dữ liệu mới nhất đến ${formatDateVN(info.latestDate)})` : ''
          }. Có thể hôm đó không quay thưởng hoặc nguồn chưa cập nhật. Hãy chọn đúng ngày quay, hoặc nhập thủ công bên dưới.${
            info && info.note ? `\n\n[Chi tiết kỹ thuật: ${info.note}]` : ''
          }`
        );
      }
    } catch (e) {
      Alert.alert('Lỗi mạng', 'Không tải được dữ liệu từ Internet. Kiểm tra kết nối rồi thử lại, hoặc nhập thủ công.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <ScrollView style={{ backgroundColor: theme.bg }} contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <SectionTitle>Ngày quay thưởng</SectionTitle>
      <TouchableOpacity disabled={searching || saving} onPress={() => setShowPicker(true)}>
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <AppText weight="700" size={16}>
              📅 {formatDateVN(date)}
            </AppText>
            <AppText muted>Chạm để chọn</AppText>
          </View>
        </Card>
      </TouchableOpacity>
      {showPicker ? (
        <DateTimePicker value={date} mode="date" display="default" onChange={onDateChange} minimumDate={isMb ? new Date(xsmbWindow().start+'T00:00:00') : undefined}
          maximumDate={new Date((isLoto ? nextLotoDraw().date : vietnamDay())+'T23:59:59')} />
      ) : null}

      {isLoto && <>
        <SectionTitle>Kỳ quay theo giờ Việt Nam</SectionTitle>
        <View style={{flexDirection:'row',gap:10,marginBottom:10}}>
          {[13,21].map(h => (
            <Button key={h} title={'Kỳ ' + h + 'h'} variant={hour === h ? 'primary' : 'outline'}
              style={{flex:1}} disabled={searching || saving}
              onPress={() => { if (h !== hour) { setHour(h); clearSlot(); } }} />
          ))}
        </View>
        <AppText size={14} weight="700">Đang nhập kỳ {lotoLabel(slot)}</AppText>
      </>}

      <Button
        title={searching ? 'Đang tìm trên mạng…' : '🔎 Tự tìm kết quả trên mạng'}
        onPress={onSearchOnline}
        disabled={saving}
        loading={searching}
        style={{ marginTop: 4 }}
      />
      <AppText muted size={11} style={{ textAlign: 'center', marginTop: 8 }}>
        Tìm kiếm và Điền chỉ điền biểu mẫu. Kiểm tra đúng kỳ rồi bấm Lưu để chấm và cập nhật AI.
      </AppText>
      {!isLoto && lookup?.extras?.length > 0 && [lookup.found,...lookup.extras].map(d => (
        <Button key={drawKey(d)} variant="outline" title={'Điền ' + d.main.join(' ') + ' + ' + d.special.join(' ')}
          onPress={() => { setComparison(null); fillFromDraw(d); }} />
      ))}

      <SectionTitle>Nhập kết quả thực tế</SectionTitle>
      <Card>
        {isMb ? (
          <View>
            <AppText weight="700">{lo ? '27 kết quả từ ĐB đến giải 7' : 'Giải đặc biệt'}</AppText>
            <AppText muted size={13} style={{marginVertical:8}}>
              {lo ? 'Nhập đủ 27 kết quả hoặc 27 cặp số cuối theo thứ tự ĐB, G1–G7. Giữ nguyên các số lặp, cách nhau bằng dấu cách hoặc dấu phẩy.' :
                'Nhập đủ 5 chữ số hoặc 2 số cuối. Ví dụ 00107 cho kết quả 07.'}
            </AppText>
            <TextInput value={mbText} multiline={lo} keyboardType={lo?'default':'number-pad'}
              onChangeText={v=>{setMbText(v);setLookup(null);setComparison(null);}}
              accessibilityLabel={lo?'27 kết quả miền Bắc':'Giải đặc biệt miền Bắc'}
              placeholder={lo?'00107 20451 15607 …':'00107'} placeholderTextColor={theme.textMuted}
              style={{minHeight:lo?124:50,textAlignVertical:'top',fontSize:17,color:theme.text,
                borderWidth:1,borderColor:theme.border,borderRadius:10,padding:10}} />
            {lookup?.source && <AppText size={12} muted>Nguồn {lookup.source}</AppText>}
            <AppText size={13} style={{marginTop:8}}>
              {lo ? (mbText.trim()?mbText.trim().split(/[\s,;]+/).length:0) + '/27 kết quả' : 'Đề'}
              {previewMb &&
                ' • ' + previewMb.main.map(n=>String(n).padStart(2,'0')).join(' ')}
            </AppText>
          </View>
        ) : game.type === 'digit3' ? (
          <View>
            <AppText muted size={12} style={{ marginBottom: 8 }}>
              Nhập kết quả TẤT CẢ các giải (mỗi số 3 chữ số, cách nhau bởi dấu cách). Cần đủ 20 bộ số.
            </AppText>
            {PRIZE_INPUTS.map((spec) => (
              <View key={spec.key} style={{ marginBottom: 12 }}>
                <AppText weight="700" size={13} style={{ marginBottom: 4 }}>
                  {spec.label}{' '}
                  <AppText muted size={11}>
                    ({spec.count} số)
                  </AppText>
                </AppText>
                <TextInput
                  value={prize3d[spec.key]}
                  onChangeText={(t) => setPrize3d({ ...prize3d, [spec.key]: t.replace(/[^0-9 ]/g, '') })}
                  keyboardType="number-pad"
                  placeholder={spec.key === 'special' ? 'vd: 076 648' : `vd: ${spec.count} số 3 chữ số`}
                  placeholderTextColor={theme.textMuted}
                  style={{
                    borderWidth: 1,
                    borderColor: theme.border,
                    borderRadius: 10,
                    color: theme.text,
                    fontSize: 18,
                    fontWeight: '800',
                    letterSpacing: 2,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    backgroundColor: theme.card,
                  }}
                />
              </View>
            ))}
          </View>
        ) : (
          <View>
            <AppText muted size={12} style={{ marginBottom: 6 }}>
              ⚡ Nhập nhanh: gõ các số cách nhau bởi dấu cách/phẩy{game.special ? ' (số cuối là số đặc biệt)' : ''}
            </AppText>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              <TextInput
                value={quick}
                onChangeText={setQuick}
                keyboardType="default"
                placeholder={`VD: 32 31 24 11 5${game.special ? ' 7' : ' 2'}`}
                placeholderTextColor={theme.textMuted}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: theme.border,
                  borderRadius: 10,
                  color: theme.text,
                  fontSize: 16,
                  fontWeight: '700',
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  backgroundColor: theme.card,
                }}
              />
              <Button title="Điền" onPress={applyQuick} style={{ paddingHorizontal: 18 }} />
            </View>
            <Divider />
            <AppText muted size={12} style={{ marginBottom: 8 }}>
              {game.mainCount} số chính ({game.mainMin}–{game.mainMax}) — chỉnh tay nếu cần
            </AppText>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {main.map((v, i) => (
                <Stepper
                  key={i}
                  value={v}
                  min={game.mainMin}
                  max={game.mainMax}
                  theme={theme}
                  onChange={(nv) => {
                    const arr = [...main];
                    arr[i] = nv;
                    setMain(arr);
                  }}
                />
              ))}
            </View>
            {game.special ? (
              <View style={{ marginTop: 12 }}>
                <AppText muted size={12} style={{ marginBottom: 8 }}>
                  {game.special.label} ({game.special.min}–{game.special.max})
                </AppText>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {special.map((v, i) => (
                    <Stepper
                      key={i}
                      value={v}
                      min={game.special.min}
                      max={game.special.max}
                      theme={theme}
                      onChange={(nv) => {
                        const arr = [...special];
                        arr[i] = nv;
                        setSpecial(arr);
                      }}
                    />
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        )}
      </Card>

      <AppText muted size={13} style={{marginBottom:10}}>
        {latest.length ? 'Chấm ' + latest.length + ' bộ cuối của kỳ đã chọn • ' + new Date(latest[0].batch + 7 * 3600000).toISOString().slice(11,16) + ' (giờ Việt Nam)' :
          isLoto ? 'Không có lượt dự đoán đầy đủ cho kỳ này. Kiểm tra lại ngày và giờ quay.' : 'Không có lượt dự đoán đầy đủ trong ngày đã chọn (giờ Việt Nam). Hãy chọn ngày khác.'}
      </AppText>
      <Button disabled={searching || !latest.length} loading={saving} title="💾 Lưu thủ công & so sánh" variant="success" onPress={() => onSave(false)} />

      {comparison && comparison.related[0]?.batch === latest[0]?.batch ? (
        <Card style={{ marginTop: 16 }}>
          <SectionTitle>Kết quả {isLoto ? lotoLabel(comparison.actual) : formatDateVN(comparison.actual.date)}</SectionTitle>
          <View style={{ alignItems: 'center', marginBottom: 8 }}>
            <NumberRow twoDigit={game.type === 'xsmb'}
              numbers={comparison.actual.main || comparison.actual.special}
              special={comparison.actual.main ? comparison.actual.special : []}
              digit3={game.type === 'digit3'}
            />
          </View>
          <Divider />
          <AppText weight="700" style={{ marginBottom: 8 }}>
            So sánh dự đoán ({comparison.related.length})
          </AppText>
          {comparison.related.length > 0 && <AppText muted size={13}>
            {comparison.evaluatedCount ? 'Đã cập nhật AI' : 'Đã chấm trước đó'} • AI học từ {comparison.samples} bộ đã chấm trong {comparison.steps} lượt của giải này.
          </AppText>}
          {comparison.related.map((p) => (
              <View key={p.id} style={{ marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Pill label={p.modelName} color={game.color} />
                  {p.result ? (
                    <AppText weight="800" color={p.result.hits > 0 ? theme.success : theme.textMuted}>
                      {lo ? 'Về ' + p.result.occurrences + ' lần' : 'Trúng ' + p.result.hits + '/' + p.result.possible}
                    </AppText>
                  ) : (
                    <AppText muted size={12}>
                      chưa đánh giá
                    </AppText>
                  )}
                </View>
                <AppText muted size={12}>{formatDateTimeVN(p.createdAt)}</AppText>
                <View style={{ marginTop: 6 }}>
                  <NumberRow twoDigit={game.type === 'xsmb'}
                    numbers={p.numbers}
                    special={p.special}
                    digit3={game.type === 'digit3'}
                    size={34}
                    specialHits={comparison.actual.special}
                    hits={
                      game.type === 'digit3'
                        ? comparison.actual.all || comparison.actual.special
                        : comparison.actual.main
                    }
                  />
                </View>
              </View>
            ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}
