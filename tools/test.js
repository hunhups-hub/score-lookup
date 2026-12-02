// รันเทสต์: node tools/test.js build/sample.json
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const assert = require('assert');
const { makeGasMock } = require('./mock_gas.js');

const CODE = fs.readFileSync(path.join(__dirname, '../src/Code.gs'), 'utf8');
const SAMPLE = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));

const copy = o => JSON.parse(JSON.stringify(o));
function load(data, opts) {
  const ctx = makeGasMock(data, opts);
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  // Apps Script ส่งค่ากลับหน้าเว็บแบบ JSON อยู่แล้ว
  const wrap = f => (...a) => JSON.parse(JSON.stringify(f(...a)));
  return { getInfo: wrap(ctx.getInfo), lookup: wrap(ctx.lookup), changePin: wrap(ctx.changePin) };
}
let n = 0;
function t(name, fn) { fn(); n++; console.log('  ok', name); }

t('getInfo แสดงห้องและค่าตั้ง', () => {
  const g = load(SAMPLE);
  const info = g.getInfo();
  assert.deepStrictEqual([...info.classes], ['ม.4-1', 'ม.4-2']);
  assert.strictEqual(info.open, true);
  assert.match(info.subject, /คณิต/);
});

t('ใส่ถูก ได้คะแนนของตัวเองครบ', () => {
  const g = load(SAMPLE);
  const r = g.lookup('ม.4-1', '10001', '1234');
  assert.strictEqual(r.ok, true);
  const row = SAMPLE.classes['ม.4-1'][2];
  assert.strictEqual(r.data.name, row[1]);
  assert.deepStrictEqual(r.data.scores.map(s => s.label), ['เก็บ 1', 'เก็บ 2', 'กลางภาค', 'ปลายภาค']);
  assert.deepStrictEqual(r.data.scores.map(s => s.max), [20, 20, 20, 40]);
  assert.strictEqual(r.data.total.value, row[7]);
  assert.strictEqual(r.data.total.max, 100);
  assert.strictEqual(r.data.grade, row[8]);
  assert.ok(!JSON.stringify(r).includes('"1234"'), 'ห้ามส่ง PIN กลับไป');
});

t('ไม่ส่งข้อมูลคนอื่นกลับไป', () => {
  const g = load(SAMPLE);
  const r = g.lookup('ม.4-1', '10001', '1234');
  const other = SAMPLE.classes['ม.4-1'][3][1];
  assert.ok(!JSON.stringify(r).includes(other));
});

t('PIN ผิด / รหัสไม่มี ได้ข้อความเดียวกัน', () => {
  const g = load(SAMPLE);
  const a = g.lookup('ม.4-1', '10001', '9999');
  const b = g.lookup('ม.4-1', '99999', '1234');
  assert.strictEqual(a.ok, false);
  assert.strictEqual(b.ok, false);
  assert.match(a.msg, /ไม่ถูกต้อง/);
  assert.match(b.msg, /ไม่ถูกต้อง/);
});

t('ผิด 5 ครั้งโดนล็อก แม้ใส่ถูกทีหลัง', () => {
  const g = load(SAMPLE);
  for (let i = 0; i < 5; i++) g.lookup('ม.4-1', '10001', '0000');
  const r = g.lookup('ม.4-1', '10001', '1234');
  assert.strictEqual(r.ok, false);
  assert.match(r.msg, /รอ 10 นาที/);
  // รหัสอื่นยังใช้ได้
  const pin2 = SAMPLE.classes['ม.4-1'][3][2];
  assert.strictEqual(g.lookup('ม.4-1', SAMPLE.classes['ม.4-1'][3][0], pin2).ok, true);
});

t('ใส่ถูกแล้วตัวนับผิดรีเซ็ต', () => {
  const g = load(SAMPLE);
  for (let i = 0; i < 4; i++) g.lookup('ม.4-1', '10001', '0000');
  assert.strictEqual(g.lookup('ม.4-1', '10001', '1234').ok, true);
  for (let i = 0; i < 4; i++) g.lookup('ม.4-1', '10001', '0000');
  assert.strictEqual(g.lookup('ม.4-1', '10001', '1234').ok, true);
});

t('ห้องที่ยังไม่มีคะแนนปลายภาค ส่งค่าว่าง', () => {
  const g = load(SAMPLE);
  const r = g.lookup('ม.4-2', '10101', '1234');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.data.scores[3].value, '');
  assert.strictEqual(r.data.total.value, '');
});

t('ปิดการดูคะแนน', () => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.settings[2][1] = false;
  const r = load(data).lookup('ม.4-1', '10001', '1234');
  assert.strictEqual(r.ok, false);
  assert.match(r.msg, /ยังไม่เปิด/);
});

t('ห้องไม่มีจริง / แท็บซ่อน / แท็บขึ้นต้น _', () => {
  const data = JSON.parse(JSON.stringify(SAMPLE));
  data.classes['_สำรอง'] = SAMPLE.classes['ม.4-1'];
  const g = load(data, { hidden: ['ม.4-2'] });
  assert.deepStrictEqual([...g.getInfo().classes], ['ม.4-1']);
  assert.strictEqual(g.lookup('_สำรอง', '10001', '1234').ok, false);
  assert.strictEqual(g.lookup('ม.4-2', '10101', '1234').ok, false);
  assert.strictEqual(g.lookup('ม.9-9', '10001', '1234').ok, false);
});

t('รหัสเป็นตัวเลข เลข 0 นำหน้า และช่องว่างเกิน', () => {
  const data = { classes: { 'ห้อง A': [
    ['เลขที่', 'รหัสนักเรียน', 'ชื่อ', 'PIN', 'งาน 1', 'งาน 2', 'หมายเหตุ'],
    [1, 1234, 'ก', 567, 8, 9.456, 'ส่งงานช้า'],
  ] } };
  const g = load(data);
  const r = g.lookup('ห้อง A', ' 01234 ', '0567');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.data.scores.map(s => s.label), ['งาน 1', 'งาน 2'], 'เลขที่ ไม่ใช่คะแนน');
  assert.strictEqual(r.data.total.value, 17.46, 'ไม่มีคอลัมน์รวม ต้องบวกเอง');
  assert.strictEqual(r.data.total.max, '');
  assert.strictEqual(r.data.note, 'ส่งงานช้า');
  assert.strictEqual(r.data.grade, '');
});

t('PIN ว่างในชีต เข้าไม่ได้', () => {
  const data = { classes: { X: [['รหัสนักเรียน', 'PIN', 'ก'], ['1', '', 5]] } };
  const g = load(data);
  assert.strictEqual(g.lookup('X', '1', '').ok, false);
  assert.strictEqual(g.lookup('X', '1', '0').ok, false);
});

t('หัวตารางไม่ครบ บอกให้แจ้งอาจารย์', () => {
  const data = { classes: { X: [['ชื่อ', 'คะแนน'], ['ก', 5]] } };
  const r = load(data).lookup('X', '1', '1');
  assert.strictEqual(r.ok, false);
  assert.match(r.msg, /หัวตาราง/);
});

t('ช่องว่าง / ข้อมูลยาวผิดปกติ', () => {
  const g = load(SAMPLE);
  assert.strictEqual(g.lookup('ม.4-1', '', '1234').ok, false);
  assert.strictEqual(g.lookup('ม.4-1', '1'.repeat(40), '1234').ok, false);
  assert.strictEqual(g.lookup('ม.4-1', null, undefined).ok, false);
});

t('นักเรียนเปลี่ยน PIN เอง อาจารย์เห็น PIN ใหม่ในชีต', () => {
  const data = copy(SAMPLE);
  const g = load(data);
  const r = g.changePin('ม.4-1', '10001', '1234', '8642');
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.strictEqual(data.classes['ม.4-1'][2][2], '8642', 'PIN ใหม่อยู่ในคอลัมน์ PIN');
  assert.strictEqual(data.classes['ม.4-1'][0].length, 9, 'ไม่สร้างคอลัมน์เพิ่ม');
  assert.strictEqual(g.lookup('ม.4-1', '10001', '1234').ok, false, 'PIN เดิมใช้ไม่ได้');
  assert.strictEqual(g.lookup('ม.4-1', '10001', '8642').ok, true);
  assert.ok(!JSON.stringify(g.lookup('ม.4-1', '10001', '8642')).includes('8642'), 'ไม่ส่ง PIN กลับไป');
  assert.strictEqual(g.lookup('ม.4-1', '10002', '9674').ok, true, 'คนอื่นไม่โดนผลกระทบ');
});

t('เปลี่ยน PIN ไม่ได้ถ้า PIN ปัจจุบันผิด / สั้น / ซ้ำของเดิม', () => {
  const g = load(copy(SAMPLE));
  assert.match(g.changePin('ม.4-1', '10001', '0000', '5678').msg, /ไม่ถูกต้อง/);
  assert.match(g.changePin('ม.4-1', '10001', '1234', '123').msg, /อย่างน้อย 4/);
  assert.match(g.changePin('ม.4-1', '10001', '1234', '01234').msg, /ไม่ซ้ำ/);
  assert.match(g.changePin('ม.4-1', '10001', '1234', ' 9999').msg, /ช่องว่าง/);
  assert.match(g.changePin('ม.4-1', '10001', '1234', 'y'.repeat(31)).msg, /ยาวเกินไป/);
});

t('เปลี่ยน PIN ด้วย PIN ผิดก็นับรวมในการล็อก', () => {
  const g = load(copy(SAMPLE));
  for (let i = 0; i < 5; i++) g.changePin('ม.4-1', '10001', '0000', '5678');
  assert.match(g.lookup('ม.4-1', '10001', '1234').msg, /รอ 10 นาที/);
});

t('PIN เป็นตัวอักษรได้ และเปลี่ยนซ้ำได้', () => {
  const data = copy(SAMPLE);
  const g = load(data);
  g.changePin('ม.4-1', '10001', '1234', 'meow');
  assert.strictEqual(g.changePin('ม.4-1', '10001', 'meow', 'woof99').ok, true);
  assert.strictEqual(g.lookup('ม.4-1', '10001', 'woof99').ok, true);
  assert.strictEqual(data.classes['ม.4-1'][2][2], 'woof99');
});

t('คอลัมน์ที่หัวขึ้นต้นด้วย _ ไม่แสดง', () => {
  const data = { classes: { X: [['รหัสนักเรียน', 'PIN', 'งาน 1', '_โน้ตครู', 'สอบย่อย ครั้งที่ 2'], ['1', '5555', 8, 'ขี้เกียจ', 7]] } };
  const r = load(data).lookup('X', '1', '5555');
  assert.deepStrictEqual(r.data.scores.map(s => s.label), ['งาน 1', 'สอบย่อย ครั้งที่ 2']);
  assert.ok(!JSON.stringify(r).includes('ขี้เกียจ'));
  assert.strictEqual(r.data.total.value, 15);
});

t('คอลัมน์คะแนนเพิ่ม/ลด ตามที่อาจารย์มี', () => {
  const data = { classes: { X: [
    ['เลขที่', 'รหัสนักเรียน', 'ชื่อ-สกุล', 'PIN', 'เก็บ 1', 'สอบย่อย 1', 'สอบย่อย 2', 'จิตพิสัย', 'กลางภาค', 'ปลายภาค', 'รวม', 'เกรด'],
    ['คะแนนเต็ม', '', '', '', 10, 10, 10, 10, 20, 40, 100, ''],
    [1, '1', 'ก', '1111', 8, 9, '', 10, 15, 30, 72, '3']] } };
  const r = load(data).lookup('X', '1', '1111');
  assert.deepStrictEqual(r.data.scores.map(s => s.label), ['เก็บ 1', 'สอบย่อย 1', 'สอบย่อย 2', 'จิตพิสัย', 'กลางภาค', 'ปลายภาค']);
  assert.strictEqual(r.data.scores[2].value, '');
  assert.strictEqual(r.data.total.value, 72);
  assert.strictEqual(r.data.grade, '3');
});

console.log(`ผ่าน ${n} เทสต์`);
