// จำลอง SpreadsheetApp / CacheService / LockService / Utilities จากข้อมูล {settings, classes}
// ใช้ทั้งในเทสต์ (node) และในหน้า demo (เบราว์เซอร์)
function makeGasMock(data, opts) {
  opts = opts || {};
  var sheets = [];
  var id = 0;
  function mk(name, values, hidden) {
    var sid = id++;
    return {
      getName: function () { return name; },
      getSheetId: function () { return sid; },
      isSheetHidden: function () { return !!hidden; },
      getDataRange: function () {
        var w = Math.max.apply(null, values.map(function (r) { return r.length; }));
        return { getValues: function () {
          return values.map(function (r) { var x = r.slice(); while (x.length < w) x.push(''); return x; });
        } };
      },
      getRange: function (row, col) {
        var range = {
          setNumberFormat: function () { return range; },
          setValue: function (v) {
            while (values.length < row) values.push([]);
            var r = values[row - 1];
            while (r.length < col) r.push('');
            r[col - 1] = v;
            return range;
          }
        };
        return range;
      }
    };
  }
  if (data.settings) sheets.push(mk('ตั้งค่า', data.settings));
  Object.keys(data.classes).forEach(function (n) {
    sheets.push(mk(n, data.classes[n], (opts.hidden || []).indexOf(n) >= 0));
  });
  var ss = {
    getSheets: function () { return sheets; },
    getSheetByName: function (n) { return sheets.filter(function (s) { return s.getName() === n; })[0] || null; }
  };
  var store = {};
  var uuid = 0;
  return {
    SpreadsheetApp: { getActiveSpreadsheet: function () { return ss; } },
    CacheService: {
      getScriptCache: function () {
        return {
          get: function (k) { return k in store ? store[k] : null; },
          put: function (k, v) { store[k] = String(v); },
          remove: function (k) { delete store[k]; }
        };
      }
    },
    LockService: { getScriptLock: function () { return { waitLock: function () {}, releaseLock: function () {} }; } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: function () { uuid++; return ('0000000' + uuid).slice(-8) + '-aaaa-bbbb-cccc-dddddddddddd'; },
      computeDigest: function (alg, text) { return sha256Signed_(text); }
    }
  };
}

// SHA-256 แบบ sync คืนค่าเป็น byte แบบมีเครื่องหมาย (-128..127) เหมือน Apps Script
function sha256Signed_(text) {
  var bytes = Array.from(new TextEncoder().encode(text));
  var K = [], H = [], p = 0, n = 2;
  while (p < 64) {
    var prime = true;
    for (var d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
    if (prime) {
      if (p < 8) H[p] = (Math.pow(n, 1 / 2) * 4294967296) | 0;
      K[p++] = (Math.pow(n, 1 / 3) * 4294967296) | 0;
    }
    n++;
  }
  var len = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (var i = 7; i >= 0; i--) bytes.push(i > 3 ? 0 : (len >>> (i * 8)) & 255);
  function rotr(x, k) { return (x >>> k) | (x << (32 - k)); }
  for (var o = 0; o < bytes.length; o += 64) {
    var w = [];
    for (var t = 0; t < 64; t++) {
      if (t < 16) w[t] = (bytes[o + 4 * t] << 24) | (bytes[o + 4 * t + 1] << 16) | (bytes[o + 4 * t + 2] << 8) | bytes[o + 4 * t + 3];
      else {
        var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
        var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
      }
    }
    var a = H[0], b = H[1], c = H[2], dd = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (t = 0; t < 64; t++) {
      var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      var t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[t] + w[t]) | 0;
      var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      var t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (dd + t1) | 0; dd = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H = [H[0] + a, H[1] + b, H[2] + c, H[3] + dd, H[4] + e, H[5] + f, H[6] + g, H[7] + h].map(function (x) { return x | 0; });
  }
  var out = [];
  H.forEach(function (x) { for (var s = 24; s >= 0; s -= 8) { var v = (x >>> s) & 255; out.push(v > 127 ? v - 256 : v); } });
  return out;
}

if (typeof module !== 'undefined') module.exports = { makeGasMock: makeGasMock, sha256Signed_: sha256Signed_ };
