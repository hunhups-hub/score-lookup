# ระบบดูคะแนนนักเรียน (Score Lookup)

เว็บให้นักเรียนดูคะแนนของตัวเองผ่านมือถือ ครูลงคะแนนใน Google Sheets เหมือนใช้ Excel นักเรียนเห็นคะแนนล่าสุดทันที ไม่ต้องเช่าเซิร์ฟเวอร์

*A mobile score lookup for Thai schools: teachers keep scores in Google Sheets, students sign in with their student ID and a PIN and see only their own row. Built with Google Apps Script, no server cost.*

**ลองใช้:** [sites.google.com/view/dookanaen-demo](https://sites.google.com/view/dookanaen-demo)
ห้อง `ม.4-1` · รหัส `10001` · PIN `1234` (ข้อมูลปลอมทั้งหมด)

| หน้าเข้าสู่ระบบ | ใบคะแนน | โหมดมืด |
| --- | --- | --- |
| ![หน้าเข้าสู่ระบบ](docs/screenshot-light-form.png) | ![ใบคะแนน](docs/screenshot-light-result.png) | ![โหมดมืด](docs/screenshot-dark-result.png) |

## ทำอะไรได้
- รองรับหลายห้อง ห้องละ 1 แท็บในชีต
- ครูวางข้อมูลจาก Excel เดิมได้เลย ระบบหาคอลัมน์ `รหัสนักเรียน`, `PIN`, `ชื่อ`, `รวม`, `เกรด` เอง คอลัมน์อื่นถือเป็นคะแนน
- แสดงคะแนนเทียบคะแนนเต็มเป็นแถบ ช่องที่ยังไม่มีคะแนนขึ้นว่า "ยังไม่มีคะแนน"
- ครูเปิด/ปิดการดูคะแนน และแก้ข้อความประกาศได้จากชีต
- เมนูในชีตสร้าง PIN 4 หลักให้นักเรียนที่ยังไม่มี

## ออกแบบเรื่องความปลอดภัย
- **เช็ค PIN ที่เซิร์ฟเวอร์เท่านั้น** หน้าเว็บไม่เคยได้ข้อมูลทั้งชีต เซิร์ฟเวอร์ส่งกลับเฉพาะแถวของคนที่ใส่รหัสและ PIN ถูก และไม่ส่ง PIN กลับไป
- **ล็อกเมื่อใส่ผิด** ใส่ผิด 5 ครั้ง รหัสนั้นถูกล็อก 10 นาที (`CacheService`)
- **ข้อความผิดพลาดแบบเดียวกัน** รหัสไม่มีจริงกับ PIN ผิดได้ข้อความเหมือนกัน เดารหัสที่มีอยู่จริงไม่ได้
- **กันโค้ดแปลกปลอม** ค่าทุกอย่างจากชีต escape ก่อนแสดงบนหน้าเว็บ
- **ไม่ใช้เลขบัตรประชาชน** ใช้รหัสนักเรียน + PIN แทน (PDPA)

## ทำงานยังไง
```
นักเรียน (มือถือ) ──รหัส + PIN──▶ Code.gs: lookup() ──อ่าน──▶ Google Sheets
         ▲                              │
         └──────── แถวของคนนั้นคนเดียว ◀─┘
```
- `src/Code.gs` ฝั่งเซิร์ฟเวอร์ `getInfo()` ส่งรายชื่อห้องกับประกาศ `lookup()` หาแถวและเช็ค PIN
- `src/Index.html` หน้าเว็บ เรียกเซิร์ฟเวอร์ผ่าน `google.script.run`
- `src/Setup.gs` สร้างข้อมูลปลอมสำหรับ demo
- โค้ดที่คิด (`lookupCore_`, `columns_`, `buildResult_`) แยกจากโค้ดที่เรียก Google เพื่อให้เทสต์บนเครื่องได้

## เทสต์
มีเทสต์ 13 กรณี รันด้วย Node โดยจำลอง `SpreadsheetApp` และ `CacheService` ไม่ต้องขึ้น Google จริง

```bash
pip install openpyxl
python tools/make_sample.py build      # สร้างข้อมูลปลอม
node tools/test.js build/sample.json   # รันเทสต์
python tools/build_demo.py             # ได้ build/demo.html เปิดในเบราว์เซอร์ได้เลย
```

ตัวอย่างที่เทสต์: PIN ผิดต้องไม่ผ่าน, ผิดครบ 5 ครั้งต้องล็อกแม้ใส่ถูกทีหลัง, ห้ามส่ง PIN หรือข้อมูลคนอื่นกลับไป, รหัสที่มีเลข 0 นำหน้า, ห้องที่ซ่อนอยู่, ชีตที่หัวตารางไม่ครบ

## ติดตั้ง
ดู [docs/SETUP.md](docs/SETUP.md) ใช้เวลาประมาณ 10 นาที

## โครงสร้าง
```
src/        โค้ดที่วางใน Apps Script (Code.gs, Index.html, Setup.gs)
tools/      สร้างข้อมูลปลอม, เทสต์, สร้างหน้า demo, แคปหน้าจอ
docs/       คู่มือติดตั้งและรูปหน้าจอ
```

## เครื่องมือ
Google Apps Script · Google Sheets · Google Sites · HTML/CSS/JavaScript · Node (เทสต์) · Python (สร้างข้อมูลปลอม, Playwright แคปหน้าจอ)

---

repo นี้เป็นเวอร์ชัน demo เพื่อเป็นผลงาน สงวนลิขสิทธิ์ ไม่อนุญาตให้นำไปใช้เชิงพาณิชย์ ถ้าสนใจใช้ในโรงเรียน ติดต่อผ่าน GitHub ได้
