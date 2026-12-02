/**
 * ระบบดูคะแนนนักเรียน (Google Apps Script ผูกกับ Google Sheets)
 *
 * โครงสร้างชีต
 *   แท็บ "ตั้งค่า"  : คอลัมน์ A หัวข้อ, B ค่า  -> ชื่อวิชา / เปิดให้ดูคะแนน (TRUE/FALSE) / ประกาศ
 *   แท็บอื่นๆ       : 1 แท็บ = 1 ห้อง
 *     แถว 1  หัวตาราง ต้องมี "รหัสนักเรียน" กับ "PIN" (คอลัมน์อื่นถือเป็นคะแนน)
 *     แถว 2  (ไม่บังคับ) ช่องแรกเขียน "คะแนนเต็ม" แล้วใส่คะแนนเต็มของแต่ละช่อง
 *     แถวถัดไป นักเรียน 1 คนต่อ 1 แถว
 *   คอลัมน์ที่หัวขึ้นต้นด้วย _ จะไม่แสดงให้นักเรียนเห็น
 *   แท็บที่ชื่อขึ้นต้นด้วย _ หรือถูกซ่อน จะไม่โชว์ให้นักเรียนเลือก
 *
 * รหัสผ่าน: ครั้งแรกนักเรียนใช้ PIN ที่อาจารย์ให้ แล้วตั้งรหัสผ่านเองได้
 *   ระบบเก็บแบบเข้ารหัส (hash) ในคอลัมน์ "_รหัสผ่าน" (สร้างให้อัตโนมัติ)
 *   ตั้งรหัสผ่านแล้ว PIN เดิมจะใช้ไม่ได้ ถ้านักเรียนลืม อาจารย์ลบช่อง _รหัสผ่าน ของคนนั้น แล้วใช้ PIN ได้อีกครั้ง
 *
 * ความปลอดภัย: นักเรียนไม่เคยได้ข้อมูลทั้งชีต เซิร์ฟเวอร์ส่งกลับเฉพาะแถวของคนที่ใส่ถูก
 * และถ้าใส่ผิดเกิน MAX_FAILS ครั้ง รหัสนั้นจะถูกล็อก LOCK_SECONDS วินาที
 */

var SETTINGS_SHEET = 'ตั้งค่า';
var PW_HEADER = '_รหัสผ่าน';
var MAX_FAILS = 5;
var LOCK_SECONDS = 600;
var PW_MIN = 6;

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

function lookup(className, studentId, secret) {
  var a = authenticate_(className, studentId, secret);
  if (!a.ok) return a;
  var res = buildResult_(a.values[0], a.values[a.row], a.maxRow, a.c);
  res.className = className;
  res.hasPassword = a.hasPassword;
  return { ok: true, data: res };
}

function setPassword(className, studentId, secret, newPassword) {
  newPassword = String(newPassword == null ? '' : newPassword);
  if (newPassword.length < PW_MIN) return fail_('รหัสผ่านต้องยาวอย่างน้อย ' + PW_MIN + ' ตัว');
  if (newPassword.length > 30) return fail_('รหัสผ่านยาวเกินไป (ไม่เกิน 30 ตัว)');
  if (/^\s|\s$/.test(newPassword)) return fail_('รหัสผ่านห้ามขึ้นต้นหรือลงท้ายด้วยช่องว่าง');

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var a = authenticate_(className, studentId, secret);
    if (!a.ok) return a;
    if (norm_(newPassword) === norm_(a.values[a.row][a.c.pin])) return fail_('ห้ามใช้ PIN เดิมเป็นรหัสผ่าน');

    var col = a.c.pw;
    if (col < 0) {
      col = a.values[0].length;
      a.sheet.getRange(1, col + 1).setValue(PW_HEADER);
    }
    a.sheet.getRange(a.row + 1, col + 1).setNumberFormat('@').setValue(hashPassword_(newPassword));
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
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

/* ---------- ยืนยันตัวตน + ล็อกเมื่อใส่ผิด ---------- */

function authenticate_(className, studentId, secret) {
  studentId = String(studentId == null ? '' : studentId).trim();
  secret = String(secret == null ? '' : secret);
  if (!studentId || !secret.trim()) return fail_('กรอกรหัสนักเรียนและ PIN/รหัสผ่านให้ครบ');
  if (studentId.length > 30 || secret.length > 30) return fail_('รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง');

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!readSettings_(ss).open) return fail_('ตอนนี้อาจารย์ยังไม่เปิดให้ดูคะแนน');

  var sheet = classSheets_(ss).filter(function (sh) { return sh.getName() === className; })[0];
  if (!sheet) return fail_('ไม่พบห้องเรียนนี้ ลองโหลดหน้าใหม่');

  var cache = CacheService.getScriptCache();
  var key = 'fail_' + sheet.getSheetId() + '_' + encodeURIComponent(norm_(studentId));
  var fails = Number(cache.get(key) || 0);
  if (fails >= MAX_FAILS) return fail_('ใส่ผิดหลายครั้งเกินไป รอ 10 นาทีแล้วลองใหม่');

  var values = sheet.getDataRange().getValues();
  var m;
  try {
    m = matchRow_(values, studentId, secret);
  } catch (e) {
    return fail_('แท็บของห้องนี้ตั้งหัวตารางไม่ครบ (ต้องมี "รหัสนักเรียน" และ "PIN") แจ้งอาจารย์ด้วยนะ');
  }
  if (!m.ok) {
    cache.put(key, String(fails + 1), LOCK_SECONDS);
    var left = MAX_FAILS - fails - 1;
    return fail_('รหัสนักเรียนหรือรหัสผ่านไม่ถูกต้อง' + (left > 0 && left <= 2 ? ' (ลองได้อีก ' + left + ' ครั้ง)' : ''));
  }
  cache.remove(key);
  return { ok: true, sheet: sheet, values: values, row: m.row, c: m.c, maxRow: m.maxRow, hasPassword: m.hasPassword };
}

// หาแถวของนักเรียน ถ้ามีรหัสผ่านที่ตั้งเองแล้ว ใช้รหัสผ่าน ถ้ายังไม่มี ใช้ PIN
function matchRow_(values, studentId, secret) {
  if (!values.length) return { ok: false };
  var c = columns_(values[0]);
  if (c.id < 0 || c.pin < 0) throw new Error('SETUP');
  var start = 1;
  var maxRow = null;
  if (values.length > 1 && isMaxRow_(values[1])) { maxRow = values[1]; start = 2; }

  var sid = norm_(studentId);
  for (var r = start; r < values.length; r++) {
    var row = values[r];
    if (norm_(row[c.id]) !== sid) continue;
    var stored = c.pw >= 0 ? String(row[c.pw] == null ? '' : row[c.pw]).trim() : '';
    var ok;
    if (stored) {
      ok = checkPassword_(secret, stored);
    } else {
      var rowPin = norm_(row[c.pin]);
      ok = rowPin !== '' && rowPin === norm_(secret);
    }
    return ok ? { ok: true, row: r, c: c, maxRow: maxRow, hasPassword: !!stored } : { ok: false };
  }
  return { ok: false };
}

/* ---------- รหัสผ่าน (เก็บแบบ salt + SHA-256) ---------- */

function hashPassword_(pw, salt) {
  salt = salt || Utilities.getUuid().replace(/-/g, '').slice(0, 16);
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pw, Utilities.Charset.UTF_8);
  var hex = bytes.map(function (b) { return ((b + 256) % 256).toString(16); })
    .map(function (h) { return h.length < 2 ? '0' + h : h; }).join('');
  return salt + '$' + hex;
}

function checkPassword_(pw, stored) {
  var salt = stored.split('$')[0];
  return !!salt && hashPassword_(pw, salt) === stored;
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
    pw: find(/^_รหัสผ่าน$/),
    total: find(/^(รวม|คะแนนรวม|total)$/i),
    grade: find(/^(เกรด|ผลการเรียน|grade)$/i),
    note: find(/^หมายเหตุ$/)
  };
}

function cell_(v) {
  if (v == null) return '';
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  return String(v).trim();
}

function buildResult_(header, row, maxRow, c) {
  var skip = [c.id, c.name, c.pin, c.pw, c.total, c.grade, c.note];
  var scores = [];
  header.forEach(function (raw, i) {
    var h = String(raw == null ? '' : raw).trim();
    if (!h || h.charAt(0) === '_' || skip.indexOf(i) >= 0 || /^(เลขที่|ลำดับ|no\.?)$/i.test(h)) return;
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
