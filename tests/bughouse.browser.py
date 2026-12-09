"""Verify the integrated catalogue and Tandemschach with two linked boards."""
import os
import re
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import threading
from playwright.sync_api import sync_playwright, expect

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=assets))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
        page = browser.new_page(viewport={"width":360,"height":800}, is_mobile=True,has_touch=True)
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(f"http://127.0.0.1:{server.server_address[1]}")
        coverage = page.evaluate("""() => SchachNovaVariantCatalog.map(({id}) => ({
          id, listed: [...document.getElementById('variantSelect').options].some(o => o.value === id),
          local: SchachNovaVariantStatus(id).localRules
        }))""")
        assert len(coverage) == 30, coverage
        assert not [v for v in coverage if not v["listed"] or not v["local"]], coverage
        page.locator('#novaPlaySection [data-mode="variants"]').evaluate("(el) => el.click()")
        page.locator("#variantSelect").select_option("bughouse")
        page.locator("#launchGame").evaluate("(el) => el.click()")
        a = page.locator("#novaBughouseBoardA")
        b = page.locator("#novaBughouseBoardB")
        expect(a).to_be_visible(timeout=12000)
        expect(a.locator("button")).to_have_count(64)
        expect(b).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        def move(board, src, dest):
            board.locator(f"[data-square='{src}']").tap()
            expect(board.locator(f"[data-square='{dest}']")).to_have_class(re.compile(r"bh-(light|dark).*bh-target"))
            board.locator(f"[data-square='{dest}']").tap()
        move(a,"e2","e4")
        move(a,"d7","d5")
        move(a,"e4","d5")
        expect(page.locator(".bh-update")).to_contain_text("Brett B")
        page.get_by_role("button", name="Brett B · Weiß").tap()
        expect(b).to_be_visible()
        expect(a).to_be_hidden()
        page.locator("#novaBughouseFullB").tap()
        expect(page.locator(".bh-toolbar").first).to_be_hidden()
        expect(a).to_be_hidden()
        move(b,"g1","f3")
        page.get_by_role("button", name="Bauer, Schwarz, Reserve: 1").tap()
        b.locator("[data-square='a3']").tap()
        expect(b.locator("[data-square='a3']")).to_have_attribute("data-piece","bP")
        assert page.evaluate("schachNovaGoBack()")
        expect(page.locator(".bh-toolbar").first).to_be_visible()
        assert page.evaluate("schachNovaGoBack()")
        expect(page.locator("#homeScreen")).to_be_visible()
        page.evaluate("SchachNovaBughouse.open()")
        expect(b.locator("[data-square='a3']")).to_have_attribute("data-piece","bP")
        page.set_viewport_size({"width":900,"height":799})
        expect(a).to_be_visible()
        expect(b).to_be_visible()
        assert not errors, errors
        print("Bughouse touch flow passed at 360 px; side-by-side boards verified at 900 px.")
finally:
    server.shutdown()
