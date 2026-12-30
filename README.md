# เว็บ BaoRaeng

ไฟล์เว็บอยู่ใน `public/` ทุกครั้งที่ push branch `website` เว็บขึ้นเองสองที่

- **เว็บหลัก** https://baoraeng.com : Cloudflare Worker `baoraeng-web` (ไฟล์นิ่ง ตั้งค่าใน `wrangler.jsonc`)
- **เว็บสำรอง** https://baoraeng.onrender.com : Render (static site) ลิงก์และ QR เดิมใช้ได้ตลอด

หน้าทุกหน้าสร้างจากต้นฉบับด้วยสคริปต์ อย่าแก้ไฟล์ใน `public/` ด้วยมือ
