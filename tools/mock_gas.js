// จำลอง SpreadsheetApp / CacheService จากข้อมูล {settings, classes}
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
        return { getValues: function () { return values.map(function (r) { return r.slice(); }); } };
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
    }
  };
}
if (typeof module !== 'undefined') module.exports = { makeGasMock: makeGasMock };
