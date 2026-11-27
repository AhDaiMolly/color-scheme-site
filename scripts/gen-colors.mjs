// 预置色彩库（唯一数据源）。
// 编号规则：color_001 = 樱花粉、color_002 = 桃红（架构方案 §3.2 数据契约固定），
// 其余沿用下表的固定顺序排列，**顺序不可调整**（调整会改变 colorId，导致已保存的配色方案指向错误色卡）。
// 分组字段（hueGroup / lightnessGroup）不在本文件手工维护：
//   由 src/utils/color.ts 的 deriveHueGroup / deriveLightnessGroup 批量计算，
//   保证「数据口径 = 代码口径」，避免筛选结果与算法不一致。
// 修改色彩库请改本文件后执行 `node scripts/gen-colors.mjs` 重新生成 src/data/colors.json。
//
// 运行要求：Node ≥ 22.18（原生支持 .ts 类型擦除，脚本直接复用 color.ts 的算法实现，不做二次实现）。
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [major, minor] = process.versions.node.split('.').map((n) => Number(n));
if (major < 22 || (major === 22 && minor < 18)) {
  console.error(
    `需要 Node ≥ 22.18（当前 ${process.versions.node}）：脚本直接以原生类型擦除方式复用 src/utils/color.ts 的分组算法。`,
  );
  process.exit(1);
}

const { deriveHueGroup, deriveLightnessGroup } = await import('../src/utils/color.ts');

/** @type {[name: string, hex: string][]} 名称 + HEX，顺序即 colorId 顺序 */
const MASTER = [
  ['樱花粉', 'FFB6C1'],
  ['桃红', 'FF69B4'],
  ['樱桃红', 'FF0000'],
  ['猩红', 'DC143C'],
  ['砖红', 'B22222'],
  ['印度红', 'CD5C5C'],
  ['浅鲑', 'FFA07A'],
  ['珊瑚', 'FF7F50'],
  ['玫瑰红', 'FF007F'],
  ['酒红', '8B0000'],
  ['番茄', 'FF6347'],
  ['朱红', 'FF4500'],
  ['蜜橙', 'FF8C00'],
  ['亮橙', 'FFA500'],
  ['柑橘', 'FF6B35'],
  ['杏色', 'FBCEB1'],
  ['南瓜', 'FF7518'],
  ['胡萝卜', 'ED9121'],
  ['深橙', 'FF5722'],
  ['珊瑚橙', 'FF6B6B'],
  ['香槟', 'F7E7CE'],
  ['赭石', 'CC7722'],
  ['柠檬黄', 'FFF44F'],
  ['金黄', 'FFD700'],
  ['向日葵', 'FFDA03'],
  ['鹅黄', 'FFFACD'],
  ['芥末黄', 'DFB500'],
  ['奶油', 'FFFDD0'],
  ['琥珀', 'FFBF00'],
  ['土黄', 'CCAA00'],
  ['茉莉黄', 'F8DE7E'],
  ['香蕉黄', 'FFE135'],
  ['春绿', '00FF7F'],
  ['翠绿', '00B050'],
  ['森林绿', '228B22'],
  ['薄荷绿', '98FB98'],
  ['橄榄绿', '6B8E23'],
  ['草绿', '3CB371'],
  ['青柠', '32CD32'],
  ['苹果绿', '4CAF50'],
  ['松石绿', '009688'],
  ['军绿', '556B2F'],
  ['湖水蓝', '00E5FF'],
  ['天青', '40E0D0'],
  ['蓝绿', '0D98BA'],
  ['蒂芙尼', '81D8D0'],
  ['孔雀蓝', '00B7C3'],
  ['浅蓝绿', 'B2D8D8'],
  ['墨绿蓝', '008B8B'],
  ['海沫', '78D5D7'],
  ['冰蓝', '99E6E6'],
  ['深青', '008080'],
  ['天蓝', '00BFFF'],
  ['宝蓝', '1E90FF'],
  ['皇家蓝', '4169E1'],
  ['藏蓝', '000080'],
  ['淡蓝', 'ADD8E6'],
  ['蔚蓝', '007FFF'],
  ['钴蓝', '0047AB'],
  ['婴儿蓝', '89CFF0'],
  ['牛仔蓝', '1560BD'],
  ['午夜蓝', '191970'],
  ['丁香紫', '9966CC'],
  ['薰衣草', 'B57EDC'],
  ['葡萄紫', '6F2DA8'],
  ['紫罗兰', '8B00FF'],
  ['梅紫', '9933CC'],
  ['淡紫', 'D8BFD8'],
  ['茄紫', '614051'],
  ['紫藤', '8A6BBE'],
  ['兰紫', '9B30FF'],
  ['深紫', '4B0082'],
  ['浅粉', 'FFC0CB'],
  ['深粉', 'FF1493'],
  ['玫红', 'E91E63'],
  ['胭脂', 'C51F5D'],
  ['桃色', 'FFC4C4'],
  ['雾粉', 'F8BBD0'],
  ['蔷薇', 'E75480'],
  ['鲑鱼粉', 'FF91A4'],
  ['咖啡', '6F4E37'],
  ['拿铁', 'C8A27A'],
  ['焦糖', 'AF6E4D'],
  ['巧克力', '5C3317'],
  ['栗色', '800000'],
  ['驼色', 'C19A6B'],
  ['卡其', 'BDB76B'],
  ['杏仁', 'EFDECD'],
  ['沙色', 'C2B280'],
  ['红棕', 'A0522D'],
  ['银灰', 'C0C0C0'],
  ['雾灰', '696969'],
  ['浅灰', 'D3D3D3'],
  ['炭灰', '36454F'],
  ['铂金', 'E5E4E2'],
  ['石板灰', '708090'],
  ['鸽灰', 'A9A9A9'],
  ['烟灰', '787878'],
  ['云灰', 'BEBEBE'],
  ['铁灰', '484848'],
  ['纯白', 'FFFFFF'],
  ['米白', 'F5F5DC'],
  ['象牙白', 'FFFFF0'],
  ['雪白', 'FFFAFA'],
  ['纯黑', '000000'],
  ['炭黑', '1A1A1A'],
  ['墨色', '2C2C2C'],
  ['珍珠白', 'F8F8FF'],
  ['奶白', 'FDF5E6'],
  ['深黑', '0A0A0A'],
];

const colors = MASTER.map(([name, hex], i) => ({
  id: `color_${String(i + 1).padStart(3, '0')}`,
  name,
  hex,
  // 分组一律由算法计算，不手工维护
  hueGroup: deriveHueGroup(hex),
  lightnessGroup: deriveLightnessGroup(hex),
  isCustom: false,
}));

// 生成前自检：HEX 不重复（同一 HEX 出现两次会让两张色卡大图完全相同）
const hexSeen = new Map();
for (const c of colors) {
  if (hexSeen.has(c.hex)) {
    throw new Error(`HEX 重复：${c.hex}（${hexSeen.get(c.hex)} 与 ${c.name}/${c.id}）`);
  }
  hexSeen.set(c.hex, c.name);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'src', 'data', 'colors.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(colors, null, 2) + '\n', 'utf-8');

const byHue = {};
const byLight = {};
for (const c of colors) {
  byHue[c.hueGroup] = (byHue[c.hueGroup] ?? 0) + 1;
  byLight[c.lightnessGroup] = (byLight[c.lightnessGroup] ?? 0) + 1;
}
console.log(`written ${colors.length} colors -> ${out}`);
console.log(`hueGroup: ${JSON.stringify(byHue)}`);
console.log(`lightnessGroup: ${JSON.stringify(byLight)}`);
