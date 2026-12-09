"""Run against the complete SchachNova assets with Playwright and Chromium."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


assets = Path(os.getenv("SCHACHNOVA_ASSETS", Path(__file__).resolve().parents[1] / "app/src/main/assets"))
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=assets)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width":360,"height":780}, is_mobile=True, has_touch=True)
            page.set_default_timeout(5000)
            page.goto(f"http://127.0.0.1:{server.server_port}/index.html")
            page.evaluate("SchachNovaDuck.open()")
            board = page.locator("#duckBoard")
            status = page.locator("#duckStatus")
            fs = page.locator("#duckFullscreen")
            cell = lambda coord: board.locator(f'[data-square="{coord}"]')

            expect(board.locator(".sq")).to_have_count(64)
            fs.click()
            expect(board).to_be_visible()
            expect(status).to_be_hidden()
            cell("e2").tap()
            cell("e4").tap()
            expect(board).to_have_attribute("data-phase", "duck")
            cell("e4").tap()  # Occupied; cannot drop the duck here.
            expect(board).to_have_attribute("data-phase", "duck")
            assert page.evaluate("schachNovaGoBack()")
            expect(status).to_have_text("Weiß · Ente auf ein freies Feld setzen")
            cell("e5").tap()
            expect(cell("e5")).to_have_attribute("aria-label", "e5, Ente")
            expect(status).to_have_text("Schwarz · Figur ziehen")
            cell("e7").tap()
            expect(board.locator('[data-square="e5"].duck-target')).to_have_count(0)
            cell("d7").tap()
            cell("d5").tap()
            cell("e5").tap()  # A duck may not stay on the same square.
            expect(board).to_have_attribute("data-phase", "duck")
            cell("d7").tap()
            page.reload()
            page.evaluate("SchachNovaDuck.open()")
            expect(cell("d7")).to_have_attribute("aria-label", "d7, Ente")
            page.locator("#duckUndo").click()
            expect(cell("e5")).to_have_attribute("aria-label", "e5, Ente")
            expect(status).to_have_text("Schwarz · Figur ziehen")
            page.locator("#duckUndo").click()
            expect(status).to_have_text("Weiß · Figur ziehen")

            fs.click()
            page.evaluate("document.getElementById('duckPromotionDialog').showModal()")
            expect(page.locator("#duckPromotionDialog")).to_be_visible()
            assert page.evaluate("schachNovaGoBack()")
            expect(page.locator("#duckPromotionDialog")).to_be_hidden()
            expect(status).to_be_hidden()
            for a,b,duck in [
                ("e2","e4","a3"),("f7","f6","a4"),("d1","h5","a3"),("g7","g5","a4"),("h5","e8",None)
            ]:
                cell(a).tap()
                cell(b).tap()
                if duck:
                    cell(duck).tap()
            expect(status).to_have_text("Weiß gewinnt · König geschlagen")
            expect(board).to_have_attribute("data-phase", "over")
            expect(cell("e8")).to_have_attribute("aria-label", "e8, Weiß Dame")
            assert page.evaluate("schachNovaGoBack()")
            expect(page.locator("#duckScreen")).to_be_hidden()
            expect(page.locator("#homeScreen")).to_be_visible()
            browser.close()
    finally:
        server.shutdown()
print("Real Chromium: Duck Chess placement, blocker, persistence, full-turn undo, fullscreen Back, and king capture passed")
