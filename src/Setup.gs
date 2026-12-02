/**
 * สร้างแท็บข้อมูลตัวอย่าง (ข้อมูลปลอม) ไว้ลองระบบ
 * กดรัน setupDemo ครั้งเดียว ใช้กับชีตจริงของอาจารย์ไม่ต้องมีไฟล์นี้
 */
var DEMO_DATA = {"settings": [["หัวข้อ", "ค่า"], ["ชื่อวิชา", "คณิตศาสตร์ ม.4 (ตัวอย่าง)"], ["เปิดให้ดูคะแนน", true], ["ประกาศ", "คะแนนปลายภาค ม.4-2 จะประกาศหลังสอบ มีข้อสงสัยติดต่ออาจารย์ที่ห้องพักครู"]], "classes": {"ม.4-1": [["รหัสนักเรียน", "ชื่อ-สกุล", "PIN", "เก็บ 1", "เก็บ 2", "กลางภาค", "ปลายภาค", "รวม", "เกรด"], ["คะแนนเต็ม", "", "", 20, 20, 20, 40, 100, ""], ["10001", "เด็กชายณัฐ ใจดี", "1234", 14, 12, 11, 19, 56, "1.5"], ["10002", "เด็กหญิงณัฐ รักเรียน", "9674", 16, 9, 8, 17, 50, "1"], ["10003", "เด็กชายชลธิชา มั่นคง", "8279", 19, 9, 16, 21, 65, "2.5"], ["10004", "เด็กหญิงวรรณ มั่นคง", "7359", 19, 13, 20, 15, 67, "2.5"], ["10005", "เด็กชายธนา บุญมา", "5574", 14, 11, 11, 39, 75, "3.5"], ["10006", "เด็กหญิงศิริ รักเรียน", "1519", 16, 10, 13, 26, 65, "2.5"], ["10007", "เด็กชายอรุณ ใจดี", "7527", 18, 10, 14, 17, 59, "1.5"], ["10008", "เด็กหญิงมายด์ ศรีสุข", "9459", 13, 20, 9, 16, 58, "1.5"]], "ม.4-2": [["รหัสนักเรียน", "ชื่อ-สกุล", "PIN", "เก็บ 1", "เก็บ 2", "กลางภาค", "ปลายภาค", "รวม", "เกรด"], ["คะแนนเต็ม", "", "", 20, 20, 20, 40, 100, ""], ["10101", "เด็กชายภูมิ ทองดี", "1234", 11, 12, 9, "", "", ""], ["10102", "เด็กหญิงนภัส ทองดี", "7428", 20, 14, 10, "", "", ""], ["10103", "เด็กชายเจษฎา ศรีสุข", "3432", 20, 13, 19, "", "", ""], ["10104", "เด็กหญิงกานต์ สุขสันต์", "8751", 13, 11, 15, "", "", ""], ["10105", "เด็กชายนภัส ทองดี", "9125", 13, 19, 13, "", "", ""], ["10106", "เด็กหญิงสมชาย มั่นคง", "0525", 15, 15, 12, "", "", ""], ["10107", "เด็กชายกานต์ มั่นคง", "9292", 15, 12, 18, "", "", ""], ["10108", "เด็กหญิงขวัญ บุญมา", "7517", 12, 13, 10, "", "", ""]]}};

function setupDemo() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  function put(name, rows) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    sh.clear();
    var w = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    var data = rows.map(function (r) { var x = r.slice(); while (x.length < w) x.push(''); return x; });
    sh.getRange(1, 1, data.length, w).setNumberFormat('@').setValues(data.map(function (r) { return r.map(String); }));
    sh.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#dde6fb');
    sh.setFrozenRows(1);
    return sh;
  }
  var st = put('ตั้งค่า', DEMO_DATA.settings);
  st.getRange('B3').setNumberFormat('General').setValue(true);
  Object.keys(DEMO_DATA.classes).forEach(function (name) {
    var rows = DEMO_DATA.classes[name];
    var sh = put(name, rows);
    // คะแนนให้เป็นตัวเลข (คอลัมน์ D เป็นต้นไป ยกเว้นเกรด)
    var nums = rows.slice(1).map(function (r) { return r.slice(3, 8).map(function (v) { return v === '' ? '' : Number(v); }); });
    sh.getRange(2, 4, nums.length, 5).setNumberFormat('General').setValues(nums);
    // รวม (H) กับ เกรด (I) เป็นสูตร แก้คะแนนแล้วเปลี่ยนตามเอง
    var f = [];
    for (var r = 3; r <= rows.length; r++) {
      f.push(['=IF(COUNT(D' + r + ':G' + r + ')<4,"",SUM(D' + r + ':G' + r + '))',
              '=IF(H' + r + '="","",IFS(H' + r + '>=80,"4",H' + r + '>=75,"3.5",H' + r + '>=70,"3",H' + r + '>=65,"2.5",H' + r + '>=60,"2",H' + r + '>=55,"1.5",H' + r + '>=50,"1",TRUE,"0"))']);
    }
    sh.getRange(3, 8, f.length, 2).setNumberFormat('General').setFormulas(f);
    sh.setFrozenRows(2);
    sh.setColumnWidth(2, 200);
  });
  ss.getSheets().forEach(function (sh) {
    if (sh.getName() !== 'ตั้งค่า' && !DEMO_DATA.classes[sh.getName()] && sh.getLastRow() === 0) ss.deleteSheet(sh);
  });
  ss.setActiveSheet(ss.getSheetByName('ตั้งค่า'));
}
