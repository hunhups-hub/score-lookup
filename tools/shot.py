import sys
from playwright.sync_api import sync_playwright

page_path, out = sys.argv[1], sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch()
    errors = []
    for theme, w in [("light", 390), ("dark", 390)]:
        pg = b.new_page(viewport={"width": w, "height": 844}, color_scheme=theme)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errors.append(m.text))
        pg.goto("file://" + page_path)
        pg.wait_for_function("document.querySelectorAll('#cls option').length > 2")
        pg.screenshot(path=f"{out}-{theme}-form.png")
        # ผิด PIN ก่อน
        pg.click("#fillDemo"); pg.fill("#pin", "0000"); pg.click("#go")
        pg.wait_for_function("document.getElementById('err').textContent.length > 0")
        print(theme, "err:", pg.inner_text("#err"))
        pg.click("#fillDemo"); pg.click("#go")
        pg.wait_for_selector(".slip", state="visible"); pg.wait_for_timeout(1400)
        pg.screenshot(path=f"{out}-{theme}-result.png", full_page=True)
        sw = pg.evaluate("document.documentElement.scrollWidth")
        print(theme, "scrollWidth", sw)
        # ห้องที่ยังไม่มีปลายภาค
        pg.click("#out"); pg.select_option("#cls", "ม.4-2"); pg.fill("#sid", "10101"); pg.fill("#pin", "1234"); pg.click("#go")
        pg.wait_for_selector(".slip", state="visible"); pg.wait_for_timeout(1200)
        if theme == "light":
            pg.screenshot(path=f"{out}-{theme}-partial.png", full_page=True)
    print("errors:", errors)
    b.close()
