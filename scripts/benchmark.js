const { loadModule, SRC } = require('./load');
const fs = require('fs');
const path = require('path');
const { GAME_LIST } = loadModule(SRC + '/constants');
const { parseGameData } = loadModule(SRC + '/data/parser');
const { backtest } = loadModule(SRC + '/models/backtest');
const { XSMB_SEED } = loadModule(SRC+'/data/xsmbSeed');
const { xsmbRows } = loadModule(SRC+'/data/xsmb');
for (const game of GAME_LIST) {
  const draws = game.type==='xsmb'
    ? xsmbRows(XSMB_SEED,{start:'2024-12-30',end:'2026-12-29'})
    : parseGameData(game.id, fs.readFileSync(path.join(process.argv[2] || 'data',game.file),'utf8'));
  const result = backtest(game.id, draws);
  console.log(
    game.name,
    draws.length,
    result.from,
    result.to,
    result.expected.toFixed(3),
    result.rows.map((r) => r.mean.toFixed(3)).join(' '),
  );
}
