"""Run against the complete SchachNova Android-layout assets, not a component mock."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import re
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionResetError):
            pass


ASSETS = Path(os.getenv("SCHACHNOVA_ASSETS", Path(__file__).resolve().parents[1] / "app/src/main/assets"))
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=ASSETS)) as server:
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width":360,"height":780}, is_mobile=True, has_touch=True)
            page.set_default_timeout(5000)
            page.on("dialog", lambda dialog: dialog.accept())
            page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(f"http://127.0.0.1:{server.server_port}/") else route.abort())
            page.goto(f"http://127.0.0.1:{server.server_port}/index.html")
            screen = page.locator("#duckScreen")
            board = page.locator("#duckBoard")
            status = page.locator("#duckStatus")
            fs = page.locator("#duckFullscreen")
            cell = lambda coord: board.locator(f'[data-square="{coord}"]')
            def open_duck(opponent):
                if not page.locator("#launchGame").is_visible():
                    if not page.locator('[data-mode="variants"]').is_visible():
                        page.locator('[data-section="play"]').first.click()
                    page.locator('[data-mode="variants"]').click()
                page.locator("#variantSelect").select_option("duck")
                page.locator("#variantOpponent").select_option(opponent)
                expect(page.locator("#timeChooser")).to_be_hidden()
                expect(page.locator("#homeBotStrength")).to_be_hidden()
                page.locator("#launchGame").click()
                expect(screen).to_be_visible()
            def act(*coords):
                for coord in coords:
                    cell(coord).tap()
            def moves(mode="bot"):
                key = "schachnova.duck.bot.v1" if mode == "bot" else "schachnova.duck.v1"
                return page.evaluate("key=>JSON.parse(localStorage.getItem(key))?.actions?.length || 0", key)
            def complete_and(action):
                # Pick the final human duck square and invoke the target action in
                # the same JS callback to guarantee that the pending bot timer
                # hasn't fired yet.
                act("e2", "e4")
                page.evaluate("""action=>{
                  document.querySelector('#duckBoard [data-square=e5]').click();
                  if (document.getElementById('duckBoard').dataset.botTurn!=='true') throw Error('bot not queued');
                  if (action==='close') schachNovaGoBack();
                  else {
                    // Neither selection nor movement is accepted during the bot turn.
                    document.querySelector('#duckBoard [data-square=d7]').click();
                    document.querySelector('#duckBoard [data-square=d6]').click();
                    document.getElementById(action).click();
                  }
                }""", action)

            open_duck("bot")
            expect(page.locator("#duckTitle")).to_have_text("Entenschach · gegen Bot")
            act("e2", "e4")
            expect(status).to_have_text("Weiß · Ente auf ein freies Feld setzen")
            assert moves() == 1
            act("e5")
            expect(board.locator('[data-square=e5] .duck-marker')).to_be_visible(timeout=700)
            expect(page.locator("#duckPlacement")).to_have_text("Du hast die Ente auf e5 gesetzt.",timeout=700)
            expect(status).to_have_text("Weiß · Figur ziehen")
            expect(page.locator("#duckPlacement")).to_contain_text("Dein Entenfeld: e5 · Bot:")
            expect(cell("e5")).to_have_class(re.compile(r"\bduck-your-placement\b"))
            assert board.locator(".duck-marker").evaluate("(e)=>e.closest('button').dataset.square") != "e5"
            assert moves() == 4  # complete human turn + complete bot turn
            assert moves("local") == 0
            expect(board.locator(".duck-marker")).to_have_count(1)
            page.locator("#duckUndo").click()
            assert moves() == 0
            expect(cell("e2")).to_have_attribute("aria-label", "e2, Weiß Bauer")
            expect(cell("e4")).to_have_attribute("aria-label", "e4")
            complete_and("duckUndo")
            page.wait_for_timeout(1100)
            assert moves() == 0
            expect(status).to_have_text("Weiß · Figur ziehen")
            complete_and("duckRestart")
            page.wait_for_timeout(1100)
            assert moves() == 0

            complete_and("close")
            expect(screen).to_be_hidden()
            page.wait_for_timeout(1100)
            assert moves() == 2  # leaving cancels the queued bot; saved human turn remains
            open_duck("local")
            expect(page.locator("#duckTitle")).to_have_text("Entenschach")
            act("d2", "d4", "e5")
            expect(status).to_have_text("Schwarz · Figur ziehen")
            assert moves("local") == 2
            assert moves() == 2
            assert page.evaluate("schachNovaGoBack()")
            open_duck("bot")
            expect(status).to_have_text("Weiß · Figur ziehen")
            assert moves() == 4  # resumes pending bot turn once, in bot save only
            assert moves("local") == 2
            fs.click()
            expect(board).to_be_visible()
            expect(status).to_be_hidden()
            assert page.evaluate("schachNovaGoBack()")
            expect(status).to_be_visible()
            browser.close()
    finally:
        server.shutdown()
print("Real Chromium (360 px): menu launch, complete offline response, undo, reset, close/cancel/resume, separate saves, fullscreen passed.")
