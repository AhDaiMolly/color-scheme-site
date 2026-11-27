/**
 * 独立复算脚本：不读 colors.json 里的分组字段，只用 src/utils/color.ts 的算法重算，
 * 再与 colors.json 的字段逐条比对，并打印抽样表供人工抽查。
 * 运行：node scripts/verify-groups.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { deriveHueGroup, deriveLightnessGroup } = await import('../src/utils/color.ts');

const colors = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/colors.json'), 'utf-8'));
console.log(`entries = ${colors.length}`);

const mismatches = colors
  .filter((c) => c.hueGroup !== deriveHueGroup(c.hex) || c.lightnessGroup !== deriveLightnessGroup(c.hex))
  .map((c) => `${c.id}/${c.name}/${c.hex} 数据=${c.hueGroup}/${c.lightnessGroup} 算法=${deriveHueGroup(c.hex)}/${deriveLightnessGroup(c.hex)}`);
console.log(`mismatches = ${mismatches.length}`);
mismatches.forEach((m) => console.log('  MISMATCH ' + m));

const hexCount = new Map();
for (const c of colors) hexCount.set(c.hex.toUpperCase(), (hexCount.get(c.hex.toUpperCase()) || []).concat(c.id));
const dups = [...hexCount.entries()].filter(([, ids]) => ids.length > 1);
console.log(`duplicate_hex_groups = ${dups.length}`);
dups.forEach(([hex, ids]) => console.log(`  DUP ${hex} -> ${ids.join(',')}`));

const dist = (key) => {
  const m = {};
  for (const c of colors) m[c[key]] = (m[c[key]] || 0) + 1;
  return m;
};
console.log('hue distribution      =', JSON.stringify(dist('hueGroup')));
console.log('lightness distribution =', JSON.stringify(dist('lightnessGroup')));

console.log('\n--- 抽样复算（算法独立重算 vs 数据字段）---');
const sampleIds = ['color_001', 'color_002', 'color_004', 'color_076', 'color_081', 'color_104', 'color_105'];
for (const id of sampleIds) {
  const c = colors.find((x) => x.id === id);
  if (!c) {
    console.log(`${id}  <not found>`);
    continue;
  }
  const h = deriveHueGroup(c.hex);
  const l = deriveLightnessGroup(c.hex);
  const ok = h === c.hueGroup && l === c.lightnessGroup ? 'OK ' : 'BAD';
  console.log(`${ok} ${id} ${c.name} ${c.hex} 数据=${c.hueGroup}/${c.lightnessGroup} 算法=${h}/${l}`);
}

const ok = mismatches.length === 0 && dups.length === 0 && colors.length >= 100;
console.log(`\nRESULT = ${ok ? 'PASS' : 'FAIL'}`);
process.exit(ok ? 0 : 1);
