// data.js の語彙データ検証: 全テーマ 10スロット×20語 / 枠内重複なし。
// 使い方: node tools/validate-data.js
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'data.js'), 'utf-8');
const THEME_PACKS = eval(src + '; THEME_PACKS');
const SLOT_META = eval(src + '; SLOT_META');
let errors = 0;
if (SLOT_META.length !== 10) { console.error('SLOT_META != 10'); errors++; }
for (const [key, pack] of Object.entries(THEME_PACKS)) {
  if (key === 'yaminabe') continue;
  if (pack.words.length !== 10) { console.error(`${key}: slots ${pack.words.length}`); errors++; }
  pack.words.forEach((slot, i) => {
    if (slot.length !== 20) { console.error(`${key} slot${i + 1}: ${slot.length} words`); errors++; }
    if (new Set(slot).size !== slot.length) { console.error(`${key} slot${i + 1}: duplicate words`); errors++; }
  });
}
const total = Object.entries(THEME_PACKS).filter(([k]) => k !== 'yaminabe')
  .reduce((n, [, p]) => n + p.words.flat().length, 0);
console.log(`themes: ${Object.keys(THEME_PACKS).length - 1}, total words: ${total}`);
if (errors) { console.error(`FAILED: ${errors} problem(s)`); process.exit(1); }
console.log('OK');
