/**
 * ระบบดูคะแนนนักเรียน (Google Apps Script ผูกกับ Google Sheets)
 *
 * โครงสร้างชีต
 *   แท็บ "ตั้งค่า"  : คอลัมน์ A หัวข้อ, B ค่า  -> ชื่อวิชา / เปิดให้ดูคะแนน (TRUE/FALSE) / ประกาศ
 *   แท็บอื่นๆ       : 1 แท็บ = 1 ห้อง
 *     แถว 1  หัวตาราง ต้องมี "รหัสนักเรียน" กับ "PIN" (ที่เหลือถือเป็นคะแนน)
 *     แถว 2  (ไม่บังคับ) ช่องแรกเขียน "คะแนนเต็ม" แล้วใส่คะแนนเต็มของแต่ละช่อง
 *     แถวถัดไป นักเรียน 1 คนต่อ 1 แถว
 *   แท็บที่ชื่อขึ้นต้นด้วย _ หรือถูกซ่อน จะไม่โชว์ให้นักเรียนเลือก
 *
 * ความปลอดภัย: นักเรียนไม่เคยได้ข้อมูลทั้งชีต เซิร์ฟเวอร์ส่งกลับเฉพาะแถวของคนที่ใส่รหัส+PIN ถูก
 * และถ้าใส่ผิดเกิน MAX_FAILS ครั้ง รหัสนั้นจะถูกล็อก LOCK_SECONDS วินาที
 */

var SETTINGS_SHEET = 'ตั้งค่า';
var MAX_FAILS = 5;
var LOCK_SECONDS = 600;

/* ---------- หน้าเว็บ ---------- */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('ดูคะแนน')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('ระบบดูคะแนน')
    .addItem('สร้าง PIN ให้นักเรียนที่ยังไม่มี', 'fillMissingPins')
    .addToUi();
}

/* ---------- เรียกจากหน้าเว็บ ---------- */

function getInfo() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var s = readSettings_(ss);
  return {
    subject: s.subject,
    open: s.open,
    notice: s.notice,
    classes: classSheets_(ss).map(function (sh) { return sh.getName(); })
  };
}

function lookup(className, studentId, pin) {
  studentId = String(studentId == null ? '' : studentId).trim();
  pin = String(pin == null ? '' : pin).trim();
  if (!studentId || !pin) return fail_('กรอกรหัสนักเรียนและ PIN ให้ครบ');
  if (studentId.length > 30 || pin.length > 30) return fail_('รหัสนักเรียนหรือ PIN ไม่ถูกต้อง');

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!readSettings_(ss).open) return fail_('ตอนนี้อาจารย์ยังไม่เปิดให้ดูคะแนน');

  var sheet = classSheets_(ss).filter(function (sh) { return sh.getName() === className; })[0];
  if (!sheet) return fail_('ไม่พบห้องเรียนนี้ ลองโหลดหน้าใหม่');

  var cache = CacheService.getScriptCache();
  var key = 'fail_' + sheet.getSheetId() + '_' + encodeURIComponent(norm_(studentId));
  var fails = Number(cache.get(key) || 0);
  if (fails >= MAX_FAILS) return fail_('ใส่ผิดหลายครั้งเกินไป รอ 10 นาทีแล้วลองใหม่');

  var res;
  try {
    res = lookupCore_(sheet.getDataRange().getValues(), studentId, pin);
  } catch (e) {
    return fail_('แท็บของห้องนี้ตั้งหัวตารางไม่ครบ (ต้องมี "รหัสนักเรียน" และ "PIN") แจ้งอาจารย์ด้วยนะ');
  }
  if (!res.found || !res.pinOk) {
    cache.put(key, String(fails + 1), LOCK_SECONDS);
    var left = MAX_FAILS - fails - 1;
    return fail_('รหัสนักเรียนหรือ PIN ไม่ถูกต้อง' + (left > 0 && left <= 2 ? ' (ลองได้อีก ' + left + ' ครั้ง)' : ''));
  }
  cache.remove(key);
  res.result.className = className;
  return { ok: true, data: res.result };
}

/* ---------- เมนูสำหรับอาจารย์ ---------- */

function fillMissingPins() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var count = 0;
  classSheets_(ss).forEach(function (sh) {
    var values = sh.getDataRange().getValues();
    if (values.length < 2) return;
    var c = columns_(values[0]);
    if (c.id < 0 || c.pin < 0) return;
    for (var r = 1; r < values.length; r++) {
      if (isMaxRow_(values[r]) || norm_(values[r][c.id]) === '') continue;
      if (String(values[r][c.pin]).trim() !== '') continue;
      sh.getRange(r + 1, c.pin + 1)
        .setNumberFormat('@')
        .setValue(String(1000 + Math.floor(Math.random() * 9000)));
      count++;
    }
  });
  SpreadsheetApp.getUi().alert('สร้าง PIN ใหม่ให้นักเรียน ' + count + ' คน');
}

/* ---------- ส่วนประมวลผล (ไม่แตะ Google API เทสต์ได้) ---------- */

function readSettings_(ss) {
  var s = { subject: '', open: true, notice: '' };
  var sh = ss.getSheetByName(SETTINGS_SHEET);
  if (!sh) return s;
  sh.getDataRange().getValues().forEach(function (r) {
    var key = String(r[0]).trim();
    var val = r[1];
    if (key === 'ชื่อวิชา') s.subject = String(val == null ? '' : val);
    else if (key === 'เปิดให้ดูคะแนน') s.open = val === true || /^(true|เปิด|ใช่|1)$/i.test(String(val).trim());
    else if (key === 'ประกาศ') s.notice = String(val == null ? '' : val);
  });
  return s;
}

function classSheets_(ss) {
  return ss.getSheets().filter(function (sh) {
    var n = sh.getName();
    return n !== SETTINGS_SHEET && n.charAt(0) !== '_' && !sh.isSheetHidden();
  });
}

// ตัดช่องว่างและเลข 0 นำหน้า เพื่อให้ "01234" กับ 1234 (ที่ชีตแปลงเป็นตัวเลข) ตรงกัน
function norm_(v) {
  return String(v == null ? '' : v).trim().replace(/^0+(?=\d)/, '');
}

function isMaxRow_(row) {
  return row.some(function (x) { return /คะแนนเต็ม/.test(String(x)); });
}

function columns_(header) {
  var h = header.map(function (x) { return String(x == null ? '' : x).trim(); });
  function find(re) {
    for (var i = 0; i < h.length; i++) if (re.test(h[i])) return i;
    return -1;
  }
  return {
    id: find(/รหัสนักเรียน|เลขประจำตัวนักเรียน|^รหัส$|^student ?id$/i),
    name: find(/ชื่อ/),
    pin: find(/^(pin|รหัสผ่าน)$/i),
    total: find(/^(รวม|คะแนนรวม|total)$/i),
    grade: find(/^(เกรด|ผลการเรียน|grade)$/i),
    note: find(/^หมายเหตุ$/)
  };
}

function lookupCore_(values, studentId, pin) {
  if (!values.length) return { found: false };
  var c = columns_(values[0]);
  if (c.id < 0 || c.pin < 0) throw new Error('SETUP');
  var start = 1;
  var maxRow = null;
  if (values.length > 1 && isMaxRow_(values[1])) { maxRow = values[1]; start = 2; }

  var sid = norm_(studentId);
  for (var r = start; r < values.length; r++) {
    var row = values[r];
    if (norm_(row[c.id]) !== sid) continue;
    var rowPin = norm_(row[c.pin]);
    if (rowPin === '' || rowPin !== norm_(pin)) return { found: true, pinOk: false };
    return { found: true, pinOk: true, result: buildResult_(values[0], row, maxRow, c) };
  }
  return { found: false };
}

function cell_(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  return String(v).trim();
}

function buildResult_(header, row, maxRow, c) {
  var skip = [c.id, c.name, c.pin, c.total, c.grade, c.note];
  var scores = [];
  header.forEach(function (raw, i) {
    var h = String(raw == null ? '' : raw).trim();
    if (!h || skip.indexOf(i) >= 0 || /^(เลขที่|ลำดับ|no\.?)$/i.test(h)) return;
    scores.push({ label: h, value: cell_(row[i]), max: maxRow ? cell_(maxRow[i]) : '' });
  });

  var total;
  if (c.total >= 0) {
    total = { value: cell_(row[c.total]), max: maxRow ? cell_(maxRow[c.total]) : '' };
  } else {
    // ไม่มีคอลัมน์รวม: บวกเองเฉพาะช่องที่เป็นตัวเลข
    var sum = 0, maxSum = 0, any = false, maxOk = true;
    scores.forEach(function (s) {
      if (typeof s.value === 'number') { sum += s.value; any = true; }
      if (typeof s.max === 'number') maxSum += s.max; else maxOk = false;
    });
    total = { value: any ? Math.round(sum * 100) / 100 : '', max: maxOk && scores.length ? maxSum : '' };
  }

  return {
    name: c.name >= 0 ? cell_(row[c.name]) : '',
    scores: scores,
    total: total,
    grade: c.grade >= 0 ? cell_(row[c.grade]) : '',
    note: c.note >= 0 ? cell_(row[c.note]) : ''
  };
}

function fail_(msg) {
  return { ok: false, msg: msg };
}
