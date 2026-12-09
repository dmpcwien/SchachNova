"""Chromium smoke test; run after shell installer from repo root.
Serve app/src/main/assets on port 8181. Needs Playwright and local Chromium.
"""
import os
from playwright.sync_api import sync_playwright, expect

url = os.environ.get("SCHACH_VARIANT_TEST_URL", "http://127.0.0.1:8181/index.html")
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH", "/usr/bin/chromium"), args=["--no-sandbox"])
    page = browser.new_page(viewport={"width":360,"height":740}, is_mobile=True, has_touch=True, device_scale_factor=1)
    if os.environ.get("SCHACH_VARIANT_INJECT") == "1":
        def inject(route):
            response = route.fetch()
            markup = response.text().replace("</head>", '<link rel="stylesheet" href="advanced-variants.css"></head>')
            markup = markup.replace("</body>", '<script src="advanced-variants.js"></script></body>')
            route.fulfill(response=response, body=markup)
        page.route(url, inject)
    page.goto(url)
    assert page.evaluate("!!window.SchachNovaAdvancedVariants")
    def select(variant):
        page.locator('#novaPlaySection [data-mode="variants"]').evaluate("(el) => el.click()")
        page.locator("#variantSelect").select_option(variant)
        expect(page.locator("#timeChooser")).to_be_hidden()
        page.locator("#launchGame").evaluate("(el) => el.click()")
        expect(page.locator("#novaAdvancedVariantScreen")).to_be_visible(timeout=12000)
    def tap(*squares):
        for sq in squares:
            page.locator(f'#nvBoard [data-square="{sq}"]').click()
    def back():
        page.get_by_role("button", name="Zurück", exact=True).last.click()
    status = page.locator("#nvStatus")
    select("grand")
    expect(page.locator("#nvBoard button")).to_have_count(100)
    tap("j3", "j4")
    expect(page.locator('#nvBoard [data-square="j4"]')).to_have_attribute("aria-label", "j4 · Weiß · Bauer")
    page.locator("#nvFull").click()
    expect(status).to_be_hidden()
    assert page.locator("#nvBoard").bounding_box()["width"] <= 360
    page.locator("#nvFull").click()
    expect(status).to_have_text("Schwarz am Zug · 10 × 10 · Lokal ohne Uhr")
    back()
    page.reload()
    select("grand")
    expect(page.locator('#nvBoard [data-square="j4"]')).to_have_attribute("aria-label", "j4 · Weiß · Bauer")
    page.locator("#nvUndo").click()
    expect(page.locator('#nvBoard [data-square="j4"]')).to_have_attribute("aria-label", "j4 · leer")
    back()
    select("seirawan")
    tap("g1", "f3")
    page.get_by_role("button", name="Falke einsetzen (g1)", exact=True).click()
    expect(page.locator('#nvBoard [data-square="g1"]')).to_have_attribute("aria-label", "g1 · Weiß · Falke")
    back()
    select("crazyhouse")
    tap("e2", "e4", "d7", "d5", "e4", "d5", "d8", "d5")
    page.get_by_role("button", name="Weiß · Bauer einsetzen", exact=True).click()
    tap("e2")
    expect(page.locator('#nvBoard [data-square="e2"]')).to_have_attribute("aria-label", "e2 · Weiß · Bauer")
    back()
    select("janggi")
    expect(page.locator("#nvBoard button")).to_have_count(90)
    tap("e2", "e2")
    expect(status).to_have_text("Schwarz am Zug · 9 × 10 · Lokal ohne Uhr")
    back()
    select("minishogi")
    expect(page.locator("#nvBoard button")).to_have_count(25)
    back()
    for variant, count in {
        "placement":64, "extinction":64, "knightmate":64, "shogi":81, "xiangqi":90, "makruk":64,
        "shatranj":64, "amazon":64, "losalamos":36, "capahouse":80, "capablanca":80, "janus":80,
    }.items():
        select(variant)
        expect(page.locator("#nvBoard button")).to_have_count(count)
        assert page.locator("#nvBoard").bounding_box()["width"] <= 360
        back()
    print("17 Varianten in Chromium bei 360 px gestartet; 10×10 Grand Chess + resume/undo/fullscreen; Seirawan gating; Crazyhouse drop; Janggi pass; 5×5 Mini-Shogi.")
