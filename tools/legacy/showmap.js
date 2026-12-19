const fs = require('fs'), vm = require('vm');
const code = ['01_core', '02_data', '03_map', '04_nav'].map(f => fs.readFileSync('src/' + f + '.js', 'utf8')).join('\n');
const ctx = { console }; vm.createContext(ctx);
vm.runInContext(code + `
let s = '';
for (let y = 0; y < MH; y++) { for (let x = 0; x < MW; x++) { const t = grid[y * MW + x]; s += t === 1 ? '#' : t === 2 ? 'B' : t === 3 ? 'c' : exposure[y * MW + x] ? 'x' : '.'; } s += '\\n'; }
console.log(s);`, ctx);
