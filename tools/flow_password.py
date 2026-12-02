"""เทสต์ขั้นตอนตั้งรหัสผ่านบนหน้า demo จริงในเบราว์เซอร์ (Playwright)"""
import sys
from playwright.sync_api import sync_playwright

page_path, shot = sys.argv[1], sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={"width": 390, "height": 844})
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto("file://" + page_path)
    pg.wait_for_function("document.querySelectorAll('#cls option').length > 2")

    def login(pw):
        pg.select_option("#cls", "ม.4-1"); pg.fill("#sid", "10001"); pg.fill("#pin", pw); pg.click("#go")
        pg.wait_for_function("document.getElementById('err').textContent || !document.getElementById('result').hidden")

    login("1234")
    assert pg.inner_text("#pwBtn") == "ตั้งรหัสผ่านของตัวเอง"
    pg.click("#pwBtn")
    pg.fill("#pw1", "abc"); pg.fill("#pw2", "abc"); pg.click("#pwGo")
    assert "อย่างน้อย 6" in pg.inner_text("#pwErr")
    pg.fill("#pw1", "ninja2026"); pg.fill("#pw2", "ninja2027"); pg.click("#pwGo")
    assert "ไม่ตรงกัน" in pg.inner_text("#pwErr")
    pg.fill("#pw2", "ninja2026")
    pg.screenshot(path=shot + "-form.png", full_page=True)
    pg.click("#pwGo")
    pg.wait_for_selector("#pwOk:not([hidden])")
    print("saved:", pg.inner_text("#pwOk"))
    pg.screenshot(path=shot + "-saved.png", full_page=True)

    pg.click("#out")
    login("1234")
    print("PIN after set:", pg.inner_text("#err"))
    assert "ไม่ถูกต้อง" in pg.inner_text("#err")
    login("ninja2026")
    assert not pg.is_hidden("#result")
    assert pg.inner_text("#pwBtn") == "เปลี่ยนรหัสผ่าน"
    print("login with new password OK; errors:", errors)
    b.close()
