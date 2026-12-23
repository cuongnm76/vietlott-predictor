const { loadModule, SRC } = require('./load');
const fs = require('fs');
const path = require('path');
const { GAME_LIST } = loadModule(SRC + '/constants');
const { parseGameData } = loadModule(SRC + '/data/parser');
const { backtest } = loadModule(SRC + '/models/backtest');
for (const game of GAME_LIST) {
  const data = fs.readFileSync(path.join(process.argv[2] || 'data', game.file), 'utf8');
  const draws = parseGameData(game.id, data);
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
