// wrangler เรียกเองก่อนขึ้นทุกครั้ง: ตัดคลิปใน clip/ เป็นท่อนละ 2 MB ไว้ใน public/part และจดขนาดไฟล์ไว้ใน clips.json
import fs from 'node:fs';
process.chdir(import.meta.dirname);
const PART = 2097152, sizes = {};
fs.rmSync('public/part', { recursive: true, force: true });
for (const f of fs.existsSync('clip') ? fs.readdirSync('clip') : []) {
  const name = f.slice(0, -4), b = fs.readFileSync('clip/' + f);
  // หน้าเว็บรู้ว่าท่อนไหนเป็นท่อนสุดท้ายจากการที่มันสั้นกว่า 2 MB
  if (!f.endsWith('.mp4') || b.length % PART === 0) throw new Error('clip/' + f);
  fs.mkdirSync('public/part/' + name, { recursive: true });
  for (let i = 0; i * PART < b.length; i++) fs.writeFileSync(`public/part/${name}/${i}`, b.subarray(i * PART, (i + 1) * PART));
  sizes[name] = b.length;
}
fs.writeFileSync('clips.json', JSON.stringify(sizes));
console.log('clips', sizes);
