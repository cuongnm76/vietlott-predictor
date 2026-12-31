const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadModule, SRC } = require('./load');
const { normalizeDraw, mergeDraws, parseGameData } = loadModule(SRC + '/data/parser');
const { GAMES, MODEL_IDS } = loadModule(SRC + '/constants');
const { backtest, startBacktest, seeded } = loadModule(SRC + '/models/backtest');
const { evaluatePrediction, recordResult } = loadModule(SRC + '/models/learning');
const { predictSimulated } = loadModule(SRC + '/models/predict');
const { bayesianScores } = loadModule(SRC + '/models/scoring');
const date = '2024-02-29';
const result = [1, 2, 3, 4, 5, 6];
const mega = (rec) => normalizeDraw(GAMES.mega645, { date, result, ...rec });
const history = Array.from({ length: 8 }, (_, i) => ({
  date: '2024-01-0' + (i + 1),
  result: [1, 2, 3, 4, 5, 6 + i],
}));
test('calendar, syntax, bounds and uniqueness', () => {
  for (const bad of ['2023-02-29', '2024-13-01', '01/01/2024']) assert.equal(mega({ date: bad }), null);
  for (const n of [0, 46, 5, '6x', 6.5, null, true])
    assert.equal(mega({ result: [1, 2, 3, 4, 5, n] }), null);
  assert.deepEqual(mega({ result: ['06', 5, 4, 3, 2, 1] }).main, result);
  assert.equal(parseGameData('mega645', 'bad\n' + JSON.stringify({ date, result })).length, 1);
});
test('Power bonus preserved but not counted', () => {
  const actual = normalizeDraw(GAMES.power655, { date, result: [...result, 7] });
  assert.equal(actual.bonus, 7);
  assert.equal(evaluatePrediction('power655', { numbers: [7] }, actual).hits, 0);
  assert.equal(normalizeDraw(GAMES.power655, { date, result: [...result, 6] }), null);
});
test('Loto orders numeric IDs, replaces corrections, separates special pool', () => {
  const a = { date, result, id: '10' };
  const b = { ...a, id: '09', result: [1, 2, 3, 4, 5, 1] };
  const draws = mergeDraws('loto535', [a, b, a, { ...a, result: [1, 2, 3, 4, 5, 12] }]);
  assert.deepEqual(
    draws.map((d) => d.special[0]),
    [1, 12],
  );
  assert.equal(evaluatePrediction('loto535', { numbers: [1], special: [1] }, draws[0]).hits, 2);
  assert.equal(mergeDraws('loto535', [{ date, result: [1, 2, 3, 4, 5, 13] }]).length, 0);
});
test('Max 3D keeps zeros and counts a match once', () => {
  const actual = normalizeDraw(GAMES.max3d, { date, prizes: { special: [0, '07'], first: [7] } });
  assert.deepEqual(actual.all, ['000', '007', '007']);
  assert.equal(evaluatePrediction('max3d', { numbers: ['007', '007'] }, actual).hits, 1);
  assert.throws(() => backtest('max3d', [actual], { warmup: 1 }));
});
test('no training on empty evaluation', () => {
  assert.deepEqual(recordResult({}, 'mega645', [], mega({})).stats, {});
});
test('Bayesian categorical distribution sums to one', () => {
  const s = bayesianScores([result, result], 1, 45);
  assert.ok(Math.abs(Object.values(s).reduce((a, b) => a + b) - 1) < 1e-10);
});
test('walk forward is repeatable, order independent and prefix invariant', () => {
  const opts = { warmup: 3, limit: 10, sims: 10 };
  const step = startBacktest('mega645', history, opts);
  assert.deepEqual(step().rows, backtest('mega645', history.slice(0, 4), opts).rows);
  const r = backtest('mega645', history, opts);
  assert.deepEqual(r, backtest('mega645', [...history].reverse(), opts));
  assert.equal(r.count, 5);
  assert.equal(r.rows[0].delta, 0);
  assert.equal(r.expected, 0.8);
  assert.throws(() => backtest('mega645', history, { limit: 0 }));
});
for (const game of Object.values(GAMES))
  test(game.name + ' • six simulation models', () => {
    for (const model of MODEL_IDS) {
      const p = predictSimulated(game.id, [], model, {}, {}, 10, seeded(123));
      assert.equal(new Set(p.numbers).size, game.mainCount || game.sets);
      assert.ok(p.consensus > 0 && p.consensus <= 1);
      assert.equal(p.special.length, game.special?.count || 0);
      assert.ok(p.numbers.every((n) => (game.sets ? /^\d{3}$/.test(n) : n >= 1 && n <= game.mainMax)));
    }
  });
test('quick input keeps special equal to a main number', () => {
  const { parseQuick } = loadModule(SRC + '/data/parser');
  const read = (text) => parseQuick(GAMES.loto535, date, text);
  assert.deepEqual(read('1 2,3,4,5 05').special, [5]);
  for (const bad of ['1 2 3 4 5', '1 2 3 4 5 -6', '1 2 3 4 5 6 7']) assert.equal(read(bad), null);
});

const { migrateStorage } = loadModule(SRC + '/storage/migrate');
const { STORAGE_KEYS } = loadModule(SRC + '/constants');
function legacyStore() {
  const entries = new Map([
    ['vp:settings', '{"simulations":250}'],
    ['vp:predictions', '[{"id":"old","result":{"hits":2}}]'],
    ['vp:modelStats', '{"mega645":{"adaptive":{"count":7,"params":{"windowSize":40},"adaptiveWeights":{"gap":0.2}}}}'],
    ['vp:lastUpdate', '2025-01-01T00:00:00Z'],
    ['other', 'ignore'],
  ]);
  for (const id of Object.keys(GAMES)) {
    entries.set('vp:draws:' + id, JSON.stringify(history));
    entries.set('vp:history:' + id, '[1,2]');
  }
  return {
    entries, getAllKeys: async () => [...entries.keys()],
    getItem: async key => entries.get(key) ?? null,
    setItem: async (key, value) => entries.set(key, value),
  };
}
test('upgrade retains original bytes and activates all five histories and learned state', async () => {
  const store = legacyStore();
  const before = [...store.entries];
  await migrateStorage(store);
  for (const [key, value] of before) {
    assert.equal(await store.getItem(key), value);
    if (key.startsWith('vp:')) assert.equal(await store.getItem(key.replace('vp:', 'vp:v2:')), value);
  }
  assert.equal(await store.getItem('vp:v2:other'), null);
  assert.equal(JSON.parse(await store.getItem(STORAGE_KEYS.modelStats)).mega645.adaptive.count, 7);
  for (const id of Object.keys(GAMES)) assert.ok(await store.getItem(STORAGE_KEYS.draws(id)));
});
test('resume after write interruption without overwriting newer data or reversing reset', async () => {
  const store = legacyStore();
  const write = store.setItem;
  store.setItem = async (key,value) => {
    if (key === STORAGE_KEYS.modelStats) throw new Error('full');
    return write(key,value);
  };
  await assert.rejects(migrateStorage(store), /full/);
  assert.equal(await store.getItem('vp:v2:migrated'), null);
  store.setItem = write;
  await write(STORAGE_KEYS.settings, '{}');
  await migrateStorage(store);
  assert.equal(await store.getItem(STORAGE_KEYS.settings), '{}');
  await write(STORAGE_KEYS.modelStats, '{}');
  await migrateStorage(store);
  assert.equal(await store.getItem(STORAGE_KEYS.modelStats), '{}');
});

const { compareResult, learnDisplayed, latestBatch } = loadModule(SRC + '/models/compare');
const batchTime = Date.parse(date+"T02:00:00Z");
const batch = (offset = 0) => MODEL_IDS.map((model,i) => ({
  id: String(i + offset), saved:true, batch:batchTime+1000+offset, gameId:'mega645', model,
  createdAt:'2024-02-29T02:00:00Z', numbers:model === 'frequency' ? result : [7,8,9,10,11,12],
}));
const compare = predictions => compareResult('mega645',mega({}),predictions);
test('only latest displayed six for this game, no fallback after reload',()=>{
  const other = batch(30).map(p=>({...p,gameId:'power655'}));
  const first = compare([...other,...batch(),...batch(6)]);
  assert.equal(first.evaluatedCount,6);
  assert.deepEqual(first.related.map(p=>p.id),batch(6).map(p=>p.id));
  assert.ok(first.predictions.slice(0,12).every(p=>!p.result));
  const again = compare(JSON.parse(JSON.stringify(first.predictions)));
  assert.equal(again.evaluatedCount,0);
  assert.deepEqual(again.related,first.related);
  assert.deepEqual(again.stats,first.stats);
});
test('incomplete latest batch never borrows earlier numbers',()=>{
  assert.throws(()=>compare([...batch(10).slice(1),...batch()]));
  assert.equal(latestBatch('mega645',[]).length,0);
});
test('internal candidates and unpaired rows never train',()=>{
  const saved=compare(batch()).predictions;
  const fake = saved.map(p=>({...p,batch:batchTime+2000,displayed:false}));
  const sims = saved.map(p=>({...p,batch:batchTime+3000,saved:false}));
  assert.deepEqual(learnDisplayed([...saved,...fake,...sims,...batch(40)]),learnDisplayed(saved));
  assert.deepEqual(latestBatch('mega645',[...saved,...fake,...sims]),saved);
});
test('all 205 batches influence AI even after chart truncation',()=>{
  const first=compare(batch());
  const rows=[...first.predictions];
  for(let i=1;i<=204;i++){
    const r=compareResult('mega645',mega({result:[7,8,9,10,11,12]}),batch(i*6));
    rows.push(...r.predictions);
  }
  const stats=learnDisplayed(rows).mega645;
  assert.equal(stats.adaptive.samples,1230);
  assert.equal(stats.adaptive.learningSteps,205);
  assert.equal(stats.frequency.history.length,200);
  assert.equal(stats.frequency.hitRate,1/205);
  assert.ok(stats.adaptive.adaptiveWeights.frequency > learnDisplayed(rows.slice(6)).mega645.adaptive.adaptiveWeights.frequency);
});
test('correction requires confirmation and replaces exactly one batch',()=>{
  const first=compare(batch()).predictions;
  const next=compare([...batch(10),...first]);
  const actual=mega({result:[7,8,9,10,11,12]});
  assert.equal(compareResult('mega645',actual,next.predictions).needsConfirmation,true);
  const fixed=compareResult('mega645',actual,next.predictions,0.3,true);
  assert.deepEqual(fixed.predictions.slice(6),first);
  assert.equal(fixed.stats.mega645.frequency.hitRate,0.5);
  assert.equal(fixed.stats.mega645.adaptive.samples,12);
});
test('legacy results are rescored and explicit reset is respected',()=>{
  const old=compare(batch()).predictions;
  old.forEach(p=>p.result.hits=0);
  assert.equal(learnDisplayed(old).mega645.frequency.totalHits,6);
  assert.deepEqual(learnDisplayed(old.map(p=>({...p,excluded:true}))),{});
});
test('legacy arrays and paged storage round-trip without losing older pairs',async()=>{
  const {readPredictions,predictionEntries}=loadModule(SRC+'/storage/predictions');
  const store=legacyStore();
  const rows=Array.from({length:205},(_,i)=>compare(batch(6*i)).predictions).flat();
  await store.setItem(STORAGE_KEYS.predictions,JSON.stringify(rows));
  assert.deepEqual(await readPredictions(store),rows);
  for(const [key,value] of predictionEntries(rows,0)) await store.setItem(key,value);
  const restored=await readPredictions(store);
  assert.deepEqual(restored,rows);
  assert.equal(learnDisplayed(restored).mega645.adaptive.samples,1230);
  store.entries.delete(STORAGE_KEYS.predictions+':part:1');
  await assert.rejects(readPredictions(store),/Thiếu/);
});

const { predictBatch, selectAggregate } = loadModule(SRC + '/models/predict');
const { summarizeStats } = loadModule(SRC + '/models/learning');
const fixedStreams = () => MODEL_IDS.map(() => () => 0);
test('keep simulations and final sets separate, with independent special votes',()=>{
  const rows = predictBatch('loto535',[],{}, {},100,fixedStreams());
  const aggregate=rows[6];
  assert.equal(aggregate.modelName,'Tổng hợp dự đoán');
  assert.deepEqual(aggregate.numbers,[1,2,3,4,5]);
  assert.deepEqual(aggregate.counts,Array(5).fill(6));
  assert.deepEqual(aggregate.special,[1]);
  assert.deepEqual(aggregate.specialCounts,[6]);
  assert.deepEqual(aggregate.specialSimulationCounts,[600]);
  assert.deepEqual(aggregate.simulationCounts,Array(5).fill(600));
  assert.equal(aggregate.consensus,1);
  assert.equal(rows.some(row=>'votes' in row),false);
});
test('3D counts triples, preserves leading zeros, and isolates each request',()=>{
  for (const game of ['max3d','max3dpro']) {
    const a=predictBatch(game,[],{}, {},3,fixedStreams())[6];
    assert.deepEqual(a.numbers,['000','001']);
    assert.deepEqual(a.counts,[6,6]);
    assert.deepEqual(a.simulationCounts,[18,18]);
  }
});
test('all games rank the exact six simulation streams without rerunning them',()=>{
  for (const g of Object.values(GAMES)) {
    const rows=predictBatch(g.id,[],{}, {},1,MODEL_IDS.map((_,i)=>seeded(i+42)));
    const counts={};
    // With one round each, the six displayed sets duplicate the six samples.
    rows.slice(0,6).forEach(p=>p.numbers.forEach(x=>counts[x]=(counts[x]||0)+1));
    const expected=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]||a-b)
      .slice(0,g.mainCount||g.sets).sort((a,b)=>a-b);
    assert.deepEqual(rows[6].numbers.map(String),expected);
    assert.deepEqual(rows[6].counts,expected.map(x=>counts[x]));
  }
});
test('score seven displayed rows only, keep legacy six and never train on raw votes',()=>{
  const saved=predictBatch('mega645',[],{}, {},10,fixedStreams()).map((p,i)=>({
    ...p,id:'new'+i,batch:batchTime+5000,batchSize:7,saved:true,displayed:true
  }));
  const old=compare(batch()).predictions;
  const out=compare([...saved,...old]);
  assert.equal(out.evaluatedCount,7);
  assert.equal(out.related[6].result.hits,6);
  assert.equal(out.stats.mega645.adaptive.samples,13);
  assert.equal(summarizeStats(out.stats,'mega645').aggregate.hitRate,1);
  assert.equal(compare(out.predictions).evaluatedCount,0);
  assert.throws(()=>compare([...saved.slice(0,6),...old]));
  assert.equal(compare(old).related.length,6);
});
test('repeated displayed values win even against overwhelming simulation votes',()=>{
  const sets=[[11,20],[11,20],[11,30],[20,30],[40,41],[42,43]];
  const result=selectAggregate(sets,{11:3,20:3,30:999,40:1000},2);
  assert.deepEqual(result.values,[11,20]);
  assert.deepEqual(result.counts,[3,3]);
});
test('fill exactly the missing slots, skipping simulation leaders already selected',()=>{
  const sets=[[1,9],[2,9],[3,9],[4,8],[5,8],[6,7]];
  const result=selectAggregate(sets,{9:900,8:500,10:490,6:400,7:390},4);
  assert.deepEqual(result.values,[6,8,9,10]);
  assert.deepEqual(result.counts,[1,2,3,0]);
  assert.deepEqual(result.simulationCounts,[400,500,900,490]);
});
test('no repeated special value uses simulations alone',()=>{
  const special=[[1],[2],[3],[4],[5],[6]];
  assert.deepEqual(selectAggregate(special,{1:20,4:40,12:60},1).values,[12]);
});
test('tie among repeated triples uses numeric order without simulation influence',()=>{
  const sets=[['000'],['005'],['007'],['000'],['005'],['007']];
  assert.deepEqual(selectAggregate(sets,{0:10,5:20,7:80},2).values,[0,5]);
});

const {nextLotoDraw,lotoTarget}=loadModule(SRC+'/data/loto');
const {RESULT_IDS}=loadModule(SRC+'/constants');
const lotoDate='2026-12-31';
const noon={date:lotoDate,hour:13,main:[1,2,3,4,5],special:[1]};
const night={...noon,hour:21};
const lotoBatch=(time, legacy=false)=>{
  const ms=Date.parse(lotoDate+'T'+time+'+07:00');
  return RESULT_IDS.map(model=>({
    model,gameId:'loto535',id:time+model,batch:ms,batchSize:7,saved:true,displayed:true,
    numbers:noon.main,special:noon.special,...(legacy?{}:{target:nextLotoDraw(ms)})
  }));
};
test('Vietnam 13h and 21h boundaries including year rollover',()=>{
  for(const [time,day,hour] of [['00:00',lotoDate,13],['12:59:59',lotoDate,13],
    ['13:00',lotoDate,21],['20:59:59',lotoDate,21],['21:00','2027-01-01',13],['23:59','2027-01-01',13]]){
    assert.deepEqual(lotoBatch(time)[0].target,{date:day,hour});
  }
});
test('Loto: score only the latest seven of each slot, in either order',()=>{
  const rows=[...lotoBatch('09:00'),...lotoBatch('12:00'),...lotoBatch('13:00'),...lotoBatch('21:00')];
  for(const [a,b] of [[night,noon],[noon,night]]){
    const first=compareResult('loto535',a,rows);
    assert.equal(first.evaluatedCount,7);
    assert.ok(first.related.every(p=>p.target.hour===a.hour && p.result.hour===a.hour));
    const second=compareResult('loto535',b,JSON.parse(JSON.stringify(first.predictions)));
    assert.equal(second.stats.loto535.adaptive.samples,14);
    assert.equal(second.predictions.filter(p=>p.result).length,14);
    assert.ok(second.predictions.filter(p=>p.result).every(p=>/^(12|13):/.test(p.id)));
    assert.equal(compareResult('loto535',a,second.predictions).evaluatedCount,0);
    const fixed=compareResult('loto535',{...a,special:[9]},second.predictions,0.3,true);
    assert.deepEqual(latestBatch('loto535',fixed.predictions,b),second.related);
  }
});
test('Loto: never score a different hour or date, even when replacing',()=>{
  const rows=lotoBatch('14:20');
  for(const d of [noon,{...night,date:'2027-01-01'},{...night,hour:undefined}])
    assert.throws(()=>compareResult('loto535',d,rows,0.3,true));
});
test('legacy unscored batch uses creation time, historical results keep unknown hour',()=>{
  const rows=lotoBatch('15:15',true);
  assert.equal(latestBatch('loto535',rows,night).length,7);
  assert.equal(lotoTarget({...rows[0],result:{date:lotoDate}}),null);
});
test('Loto: identical numbers stay separate, correction retains issue ID',()=>{
  const rows=mergeDraws('loto535',[{...night,id:'manual'},{...noon,id:'manual'},
    {date:lotoDate,result,id:'01111'},{date:lotoDate,result,id:'01112'},{...noon,id:'manual',special:[12]}]);
  assert.deepEqual(rows.map(d=>[d.hour,d.id,d.special[0]]),[[13,'01111',12],[21,'01112',6]]);
  assert.equal(normalizeDraw(GAMES.loto535,{...night,hour:15}),null);
});
test('Minh Chinh parses both hours even with identical results in reverse order',()=>{
  const {parseStandardTable}=loadModule(SRC+'/data/minhchinh');
  const rows=parseStandardTable('31/12/26 21h 01 02 03 04 05 01 31/12/2026 13:00 01 02 03 04 05 01',GAMES.loto535);
  assert.deepEqual(rows.map(d=>d.hour),[21,13]);
  assert.deepEqual(rows.map(d=>d.main),[night.main,noon.main]);
});
test('Minh Chinh lookup asks for loto535 and selects the requested time only',async()=>{
  const {getMinhChinhResult}=loadModule(SRC+'/data/minhchinh');
  const original=global.fetch;
  const urls=[];
  try {
    global.fetch=async url=>{
      urls.push(url);
      return {ok:true,text:async()=> '31/12/26 21h 01 02 03 04 05 12 31/12/26 13h 01 02 03 04 05 06'};
    };
    for(const h of [13,21]){
      const {found}=await getMinhChinhResult('loto535',lotoDate,h);
      assert.equal(found.hour,h);
      assert.equal(found.special[0],h===13?6:12);
    }
    assert.ok(urls.every(url=>url.includes('lotto-535')));
    global.fetch=async()=>({ok:true,text:async()=> '31/12/26 13h 01 02 03 04 05 06'});
    assert.equal((await getMinhChinhResult('loto535',lotoDate,21)).found,null);
  } finally { global.fetch=original; }
});
test('evening prediction may see noon but never the target or a later draw',()=>{
  const {beforeLotoTarget}=loadModule(SRC+'/data/loto');
  assert.ok(beforeLotoTarget(noon,night));
  assert.ok(!beforeLotoTarget(night,night));
  assert.ok(!beforeLotoTarget(noon,noon));
  assert.ok(!beforeLotoTarget({...noon,hour:undefined},night));
  assert.ok(!beforeLotoTarget({...noon,date:'2027-01-01'},night));
});

const {xsmbWindow, xsmbRows, manualXsmb, downloadXsmb} = loadModule(SRC+'/data/xsmb');
const {XSMB_SEED} = loadModule(SRC+'/data/xsmbSeed');
const snapshot={start:'2005-01-01',end:'2026-12-29'};
test('XSMB calendar window in Vietnam, no future dates',()=>{
  const window=xsmbWindow(Date.parse('2026-12-29T17:00:00Z'));
  assert.deepEqual(window,{start:'2005-01-01',end:'2026-12-30'});
  const rows=xsmbRows(XSMB_SEED,window);
  assert.equal(rows.length,7659);
  assert.equal(new Set(rows.map(d=>d.date)).size,7659);
  assert.ok(rows.every(d=>d.prizes.length===27));
  assert.equal(xsmbRows(XSMB_SEED,{start:snapshot.end,end:snapshot.end}).length,1);
});
test('XSMB extracts all 27 endings in order and only special for De',()=>{
  const last=xsmbRows(XSMB_SEED,snapshot).at(-1);
  const lo=normalizeDraw(GAMES.xsmbLo,last);
  const de=normalizeDraw(GAMES.xsmbDe,last);
  assert.deepEqual(de.main,[54]);
  assert.deepEqual(lo.main,[54,21,59,57,17,19,30,87,63,68,17,21,80,89,79,91,16,35,37,65,56,2,65,93,76,81,60]);
  assert.deepEqual(evaluatePrediction('xsmbLo',{numbers:[65]},lo),{hits:1,possible:1,occurrences:2});
  assert.equal(evaluatePrediction('xsmbDe',{numbers:[65]},de).hits,0);
});
test('manual XSMB preserves 00 and 07 and rejects incomplete or mixed entries',()=>{
  assert.deepEqual(manualXsmb(GAMES.xsmbDe,date,'00107').main,[7]);
  assert.deepEqual(manualXsmb(GAMES.xsmbDe,date,'00').main,[0]);
  assert.equal(manualXsmb(GAMES.xsmbDe,date,'007'),null);
  assert.equal(manualXsmb(GAMES.xsmbLo,date,'12 23'),null);
  assert.equal(manualXsmb(GAMES.xsmbLo,date,Array(27).fill('00').join(',')).main.length,27);
  const prizes=xsmbRows(XSMB_SEED,snapshot)[0].prizes;
  assert.deepEqual(manualXsmb(GAMES.xsmbLo,date,prizes.join(' ')).prizes,prizes);
  assert.equal(manualXsmb(GAMES.xsmbLo,date,['0',...prizes.slice(1)].join(' ')),null);
});
test('XSMB source schema, truncated records and fallback by exact date',async()=>{
  const [header,first,second]=XSMB_SEED.split('\n');
  assert.throws(()=>xsmbRows('invalid',snapshot));
  assert.equal(xsmbRows(header+'\n'+first.slice(0,50),snapshot).length,0);
  let calls=0;
  const response=await downloadXsmb(async()=>header+'\n'+(++calls===1?first:second),second.slice(0,10),snapshot);
  assert.equal(calls,2);
  assert.equal(response.rows[0].date,second.slice(0,10));
  await assert.rejects(downloadXsmb(async()=>{throw Error('offline')},null,snapshot));
});
test('XSMB seven results score only selected game and latest batch, no duplicate learning',()=>{
  const make=(id,ms)=>predictBatch(id,[],{}, {},5,fixedStreams()).map(p=>({...p,saved:true,
    displayed:true,batch:batchTime+ms,batchSize:7,id:id+ms+p.model}));
  const rows=[...make('xsmbLo',1),...make('xsmbLo',2),...make('xsmbDe',3)];
  const actual=manualXsmb(GAMES.xsmbLo,date,Array(27).fill('00').join(' '));
  const lo=compareResult('xsmbLo',actual,rows);
  assert.equal(lo.evaluatedCount,7);
  assert.ok(lo.related.every(p=>p.batch===batchTime+2 && p.result.occurrences===27 && p.result.hits===1));
  assert.equal(compareResult('xsmbLo',actual,lo.predictions).evaluatedCount,0);
  const de=compareResult('xsmbDe',manualXsmb(GAMES.xsmbDe,date,'00'),lo.predictions);
  assert.equal(de.stats.xsmbLo.adaptive.samples,7);
  assert.equal(de.stats.xsmbDe.adaptive.samples,7);
});
test('XSMB random expectation counts distinct endings, not repeated hits',()=>{
  const rows=[1,2,3].map(n=>({date:'2026-05-0'+n,main:Array(27).fill(0)}));
  const r=backtest('xsmbLo',rows,{warmup:1,sims:1});
  assert.equal(r.expected,0.01);
  assert.equal(r.rows.length,7);
});

const {multiWindow,horizonSteps}=loadModule(SRC+'/models/horizons');
test('XSMB rolling windows equal independent prefix fits without future draws',()=>{
  const draws=xsmbRows(XSMB_SEED,snapshot).slice(0,106).map(r=>normalizeDraw(GAMES.xsmbLo,r));
  const next=horizonSteps(draws,102);
  for(let end=102;end<106;end++){
    const a=next(), b=multiWindow(draws.slice(0,end));
    assert.equal(a.checks,90);
    for(const k of ['frequency','markov','gap','bayesian']){
      assert.equal(a.weights[k].length,9);
      assert.ok(Math.abs(a.weights[k].reduce((x,y)=>x+y)-1)<1e-10);
      assert.ok(a.weights[k].every((v,i)=>Math.abs(v-b.weights[k][i])<1e-10));
      assert.ok(a.scores[k].every((v,i)=>Math.abs(v-b.scores[k][i])<1e-10));
    }
  }
});
test('XSMB personal weights count only displayed, scored rows in calendar periods',()=>{
  const rows=[0,29,30,89,90,179,180,500].map((days,batch)=>({
    gameId:'xsmbDe',model:'frequency',saved:true,displayed:true,batch,numbers:[7],
    result:{date:new Date(Date.UTC(2026,11,29-days)).toISOString().slice(0,10),numbers:[batch?0:7]}
  }));
  const ai=learnDisplayed([...rows,{...rows[0],batch:10,displayed:false},{...rows[0],batch:11,result:null},rows[0]]).xsmbDe.adaptive;
  assert.deepEqual(ai.periods.frequency.map(r=>r.count),[2,4,6,8]);
  assert.equal(ai.samples,8);
  assert.ok(ai.periods.frequency.every(r=>r.hits===1));
});
test('XSMB automatic windows vary by model and remain independent of simulations',()=>{
  const history=xsmbRows(XSMB_SEED,snapshot).slice(-120).map(r=>normalizeDraw(GAMES.xsmbDe,r));
  const rows=predictBatch('xsmbDe',history,{}, {},10,fixedStreams());
  const weights=rows.filter(r=>r.windowWeights);
  assert.equal(weights.length,4);
  assert.notDeepEqual(weights[0].windowWeights,weights[1].windowWeights);
  assert.deepEqual(learnDisplayed(rows),{});
});

test('selected Vietnam day wins over later batches, even across midnight and reload',()=>{
  const midnight=Date.parse('2024-03-01T00:00:00+07:00');
  const make=(time)=>batch().map(p=>({...p,batch:time,id:time+p.model}));
  const rows=[...make(midnight),...make(midnight-86400000),...make(midnight-1)];
  const first=compare(rows);
  assert.ok(first.related.every(p=>p.batch===midnight-1));
  assert.ok(first.predictions.slice(0,12).every(p=>!p.result));
  assert.equal(first.stats.mega645.adaptive.samples,6);
  const today=compareResult('mega645',{...mega({}),date:'2024-03-01'},JSON.parse(JSON.stringify(first.predictions)));
  assert.ok(today.related.every(p=>p.batch===midnight));
  assert.equal(today.stats.mega645.adaptive.samples,12);
  assert.equal(compare(today.predictions).evaluatedCount,0);
  assert.throws(()=>compareResult('mega645',{...mega({}),date:'2024-02-28'},rows,0.3,true));
});
test('all daily games select the last seven displayed rows of the chosen day only',()=>{
  for(const id of Object.keys(GAMES).filter(id=>id!=='loto535')){
    const make=ms=>predictBatch(id,[],{}, {},5,fixedStreams()).map(p=>({...p,saved:true,
      displayed:true,batch:ms,batchSize:7,id:id+ms+p.model}));
    const today=make(batchTime+86400000), late=make(batchTime+500);
    const rows=[...today,...late,...make(batchTime)];
    assert.deepEqual(latestBatch(id,rows,{date}),late);
    assert.deepEqual(latestBatch(id,today,{date}),[]);
    assert.deepEqual(latestBatch(id,rows.slice(0,13).concat(rows.slice(14)),{date}),[]);
  }
});
