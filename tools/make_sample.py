"""สร้างไฟล์ Excel ข้อมูลปลอม (ตัวอย่างคะแนน.xlsx) และ sample.json สำหรับเทสต์/หน้า demo"""
import json
import random
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
random.seed(42)

HEADERS = ["รหัสนักเรียน", "ชื่อ-สกุล", "PIN", "เก็บ 1", "เก็บ 2", "กลางภาค", "ปลายภาค", "รวม", "เกรด"]
MAX = ["คะแนนเต็ม", "", "", 20, 20, 20, 40, 100, ""]

FIRST = ["ปิยะ", "สมชาย", "กานต์", "ณัฐ", "พิมพ์", "ธนา", "ชลธิชา", "ภูมิ", "อรุณ", "มายด์",
         "ศิริ", "เจษฎา", "นภัส", "วรรณ", "ต้นกล้า", "ขวัญ"]
LAST = ["ใจดี", "รักเรียน", "สุขสันต์", "มั่นคง", "ทองดี", "ศรีสุข", "บุญมา", "แสงทอง"]


def grade(total):
    for cut, g in [(80, "4"), (75, "3.5"), (70, "3"), (65, "2.5"), (60, "2"), (55, "1.5"), (50, "1")]:
        if total >= cut:
            return g
    return "0"


def make_class(start_id, n, missing_final=False):
    rows = []
    for i in range(n):
        sid = str(start_id + i)
        name = f"เด็กชาย{random.choice(FIRST)} {random.choice(LAST)}" if i % 2 == 0 else \
               f"เด็กหญิง{random.choice(FIRST)} {random.choice(LAST)}"
        pin = "1234" if i == 0 else f"{random.randint(0, 9999):04d}"
        s = [random.randint(10, 20), random.randint(9, 20), random.randint(8, 20)]
        if missing_final:
            final, total, g = "", "", ""
        else:
            final = random.randint(15, 40)
            total = sum(s) + final
            g = grade(total)
        rows.append([sid, name, pin, *s, final, total, g])
    return rows


classes = {
    "ม.4-1": make_class(10001, 8),
    "ม.4-2": make_class(10101, 8, missing_final=True),  # ห้องที่ยังไม่สอบปลายภาค
}
settings = [
    ["หัวข้อ", "ค่า"],
    ["ชื่อวิชา", "คณิตศาสตร์ ม.4 (ตัวอย่าง)"],
    ["เปิดให้ดูคะแนน", True],
    ["ประกาศ", "คะแนนปลายภาค ม.4-2 จะประกาศหลังสอบ มีข้อสงสัยติดต่ออาจารย์ที่ห้องพักครู"],
]

wb = Workbook()
ws = wb.active
ws.title = "ตั้งค่า"
for r in settings:
    ws.append(r)
ws.column_dimensions["A"].width = 18
ws.column_dimensions["B"].width = 70
ws["A1"].font = ws["B1"].font = Font(bold=True)

for cname, rows in classes.items():
    s = wb.create_sheet(cname)
    s.append(HEADERS)
    s.append(MAX)
    for r in rows:
        s.append(r)
    for c in s[1]:
        c.font = Font(bold=True)
        c.fill = PatternFill("solid", fgColor="DDEBF7")
    for c in s[2]:
        c.font = Font(italic=True, color="666666")
    # รหัสและ PIN เก็บเป็นข้อความ เลข 0 ข้างหน้าจะได้ไม่หาย
    for row in s.iter_rows(min_row=3):
        for idx in (0, 2):
            row[idx].number_format = "@"
    s.column_dimensions["B"].width = 28
    for col in "ACDEFGHI":
        s.column_dimensions[col].width = 12
    s.freeze_panes = "A3"
    for row in s.iter_rows():
        for c in row:
            c.alignment = Alignment(horizontal="center") if c.column != 2 else Alignment()

OUT.mkdir(parents=True, exist_ok=True)
wb.save(OUT / "ตัวอย่างคะแนน.xlsx")
json.dump({"settings": settings, "classes": {k: [HEADERS, MAX, *v] for k, v in classes.items()}},
          open(OUT / "sample.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("ok", {k: len(v) for k, v in classes.items()})
