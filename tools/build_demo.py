"""สร้าง build/demo.html = Index.html + ข้อมูลปลอม + Code.gs จริง รันในเบราว์เซอร์ได้เลย"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
page = (ROOT / "src/Index.html").read_text(encoding="utf-8")
code = (ROOT / "src/Code.gs").read_text(encoding="utf-8")
mock = (ROOT / "tools/mock_gas.js").read_text(encoding="utf-8")
data = json.loads((ROOT / "build/sample.json").read_text(encoding="utf-8"))

shim = """
var __gas = makeGasMock(DEMO_DATA);
var SpreadsheetApp = __gas.SpreadsheetApp, CacheService = __gas.CacheService, LockService = __gas.LockService, Utilities = __gas.Utilities;
window.DEMO_HINT = {cls: 'ม.4-1', sid: '10001', pin: '1234'};
window.google = {script: {run: (function make(ok, bad) {
  return new Proxy({}, {get: function (_, k) {
    if (k === 'withSuccessHandler') return function (f) { return make(f, bad); };
    if (k === 'withFailureHandler') return function (f) { return make(ok, f); };
    return function () {
      var a = arguments;
      setTimeout(function () {
        try { var r = JSON.parse(JSON.stringify(window[k].apply(null, a))); ok && ok(r); }
        catch (e) { bad && bad(e); }
      }, 400);
    };
  }});
})()}};
"""
block = ("<script>\nvar DEMO_DATA = " + json.dumps(data, ensure_ascii=False) + ";\n"
         + mock + "\n" + code + "\n" + shim + "</script>")
assert "<!--DEMO-->" in page and "</script" not in code + mock
out = page.replace("<!--DEMO-->", block).replace("<title>ดูคะแนน</title>", "<title>ดูคะแนน (ตัวอย่าง)</title>")
(ROOT / "build/demo.html").write_text(out, encoding="utf-8")
print("built", len(out), "bytes")
