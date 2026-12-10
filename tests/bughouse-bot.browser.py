"""Actual offline Bot turns and separate hot-seat state at 360 px and PC."""
import os
from pathlib import Path
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import threading
from playwright.sync_api import sync_playwright, expect

repo = Path(__file__).resolve().parents[1]
assets = repo / "app/src/main/assets"
server_script = """
import { createServer } from 'node:http';
import { serveBrowserAsset } from './online-server/browser-static.js';
const server = createServer((req,res) => {
  if(!serveBrowserAsset(req,res))res.writeHead(404).end();
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
"""

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def no_external_requests(page, base):
    errors = []
    attempts = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    def route_local(route):
        if route.request.url.startswith(base + "/"):
            route.continue_()
        else:
            attempts.append(route.request.url)
            route.abort()
    page.route("**/*", route_local)
    return errors, attempts


def board_state_flow(page):
    screen = page.locator("#novaBughouseScreen")
    a = page.locator("#novaBughouseBoardA")
    b = page.locator("#novaBughouseBoardB")
    cell = lambda board, square: board.locator(f'[data-square="{square}"]')
    expect(screen.get_by_role("heading", name="Tandemschach gegen Bots")).to_be_visible()
    expect(a.locator("button:not(:disabled)")).to_have_count(64, timeout=10000)
    expect(b.locator("button:not(:disabled)")).to_have_count(0)
    expect(screen.locator(".bh-status")).to_contain_text("Dein Bot-Partner")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    cell(a, "e2").click()
    expect(cell(a, "e4")).to_have_class("bh-light bh-target")
    cell(a, "e4").click()
    expect(cell(a, "e4")).to_have_attribute("data-piece", "wP")
    # Check that the OPPONENT actually moved, not merely a turn-label update.
    expect(a.locator(".bh-last[data-piece^='b']")).to_have_count(1, timeout=8000)
    expect(a.locator("button:not(:disabled)")).to_have_count(64)
    page.wait_for_function(
        """() => document.querySelectorAll('#novaBughouseBoardB .bh-last[data-piece^="b"]').length===1""",
        timeout=12000,
    )
    expect(b.locator("button:not(:disabled)")).to_have_count(0)
    assert page.evaluate("""() => [...document.querySelectorAll('#novaBughouseBoardA img')]
                .every(img=>img.complete&&img.naturalWidth>0)""")
    return screen, a, b


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=assets))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with subprocess.Popen(["node", "--input-type=module", "-e", server_script], cwd=repo,
                          stdout=subprocess.PIPE, text=True) as pc_server, sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"), args=["--no-sandbox"])
        try:
            mobile_base = f"http://127.0.0.1:{server.server_address[1]}"
            page = browser.new_page(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True)
            errors, attempts = no_external_requests(page, mobile_base)
            page.goto(mobile_base + "/")
            page.locator('#novaPlaySection [data-mode="variants"]').evaluate("(el) => el.click()")
            page.locator("#variantSelect").select_option("bughouse")
            page.locator("#variantOpponent").select_option("bot")
            expect(page.locator("#variantModeAvailability")).to_contain_text("drei Offline-Bots")
            expect(page.locator("#timeChooser")).to_be_hidden()
            page.locator("#launchGame").evaluate("(el) => el.click()")
            screen, a, b = board_state_flow(page)
            expect(b).to_be_hidden()
            screen.locator(".bh-switch button").nth(1).tap()
            expect(b).to_be_visible()
            expect(a).to_be_hidden()
            expect(screen.locator(".bh-clocks").nth(1)).to_be_visible()
            page.locator("#novaBughouseFullB").tap()
            expect(screen.locator(".bh-toolbar").first).to_be_hidden()
            assert page.evaluate("schachNovaGoBack()")
            expect(screen.locator(".bh-toolbar").first).to_be_visible()
            assert page.evaluate("schachNovaGoBack()")
            page.locator("#variantOpponent").select_option("local")
            page.locator("#launchGame").evaluate("(el) => el.click()")
            expect(screen.get_by_role("heading", name="Tandemschach", exact=True)).to_be_visible()
            expect(a.locator("[data-square='e2']")).to_have_attribute("data-piece", "wP")
            expect(screen.locator(".bh-clocks").nth(0)).to_be_hidden()
            assert page.evaluate("schachNovaGoBack()")
            page.locator("#variantOpponent").select_option("bot")
            page.locator("#launchGame").evaluate("(el) => el.click()")
            expect(a.locator("[data-square='e4']")).to_have_attribute("data-piece", "wP")
            assert not errors and not attempts, (errors, attempts)
            page.close()

            pc_base = f"http://127.0.0.1:{int(pc_server.stdout.readline().strip())}"
            page = browser.new_page(viewport={"width": 1120, "height": 740})
            errors, attempts = no_external_requests(page, pc_base)
            response = page.goto(pc_base + "/play/bot/")
            assert response.status == 200 and "connect-src 'self'" in response.headers["content-security-policy"]
            page.locator("#variantSelect").select_option("bughouse")
            page.locator("#launchGame").click()
            screen, a, b = board_state_flow(page)
            expect(a).to_be_visible()
            expect(b).to_be_visible()
            page.locator("#novaBughouseFullA").click()
            expect(a).to_be_visible()
            expect(b).to_be_hidden()
            expect(screen.locator(".bh-toolbar").first).to_be_hidden()
            page.keyboard.press("Escape")
            expect(b).to_be_visible()
            expect(page.locator("#novaBughouseFullA")).to_be_focused()
            screen.get_by_role("button", name="Zurück", exact=True).click()
            expect(screen).to_be_hidden()
            expect(page.locator("#launchGame")).to_be_visible()
            assert not errors and not attempts, (errors, attempts)
        finally:
            browser.close()
            pc_server.terminate()
finally:
    server.shutdown()
print("Tandem-Bots: APK-Webansicht 360 px und PC-Browser, drei Bot-Sitze, lokaler Modus getrennt, Vollbild; ohne externe Abfragen.")
