const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
const cache = {};

function loadModule(absPath) {
  const resolved = absPath.endsWith('.js') ? absPath : absPath + '.js';
  if (cache[resolved]) return cache[resolved].exports;
  let text = fs.readFileSync(resolved, 'utf8');

  const names = new Set();
  const re = /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_]+)/g;
  let m;
  while ((m = re.exec(text))) names.add(m[1]);

  text = text.replace(
    /import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?/g,
    'const {$1} = __require("$2");'
  );
  text = text.replace(/^\s*export\s+/gm, '');
  text += `\nmodule.exports = { ${[...names].join(', ')} };`;

  const dir = path.dirname(resolved);
  const __require = (p) => {
    if (p.startsWith('.')) return loadModule(path.resolve(dir, p));
    return require(p);
  };
  const module = { exports: {} };
  cache[resolved] = module;
  const fn = new Function('module', 'exports', '__require', text);
  fn(module, module.exports, __require);
  return module.exports;
}

module.exports = {loadModule,SRC};
