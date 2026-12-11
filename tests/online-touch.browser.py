"""Use actual Chromium touch events and deliberately omit synthesized click events."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import re
from pathlib import Path
import socket
import subprocess
import threading
import urllib.request

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
assets = Path(os.environ.get("CHESS_TEST_ASSETS", root / "app/src/main/assets"))
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

local = ThreadingHTTPServer(("127.0.0.1", 0), partial(Quiet, directory=assets))
threading.Thread(target=local.serve_forever, daemon=True).start()
server = subprocess.Popen(
    ["node", "server.js"], cwd=root / "online-server",
    env={**os.environ, "PORT": str(port)}, stdout=subprocess.PIPE, text=True,
)
try:
    assert "listening" in server.stdout.readline()
    with urllib.request.urlopen(f"http://127.0.0.1:{port}/healthz", timeout=10) as reply:
        assert reply.status == 200
    with sync_playwright() as pw:
        browser = pw.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"),
            args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-zygote"],
        )
        expect.set_options(timeout=6500)
        for variant in ["standard", "crazyhouse"]:
            phone_ctx = browser.new_context(viewport={"width": 360, "height": 800}, has_touch=True, is_mobile=True)
            phone_ctx.add_init_script(
                f"const Original=window.WebSocket;window.WebSocket=class extends Original{{"
                f"constructor(url){{super(url.startsWith('wss://schachnova-')?'ws://127.0.0.1:{port}/game':url);}}}};"
            )
            phone = phone_ctx.new_page()
            phone.goto(f"http://127.0.0.1:{local.server_port}/index.html", wait_until="domcontentloaded")
            trigger = phone.locator('[data-nova-jump=online]')
            if not trigger.is_visible():
                phone.locator(".nova-more-modes > summary").click()
            trigger.click()
            phone.locator("#onlineVariant").select_option(variant)
            phone.locator("#novaOnlineColor").select_option("white")
            phone.locator("#novaOnlineCreate").click()
            expect(phone.locator("#novaOnlineStatus")).to_contain_text("Warte auf deinen Mitspieler")
            code = phone.locator("#novaOnlineCode").input_value()
            pc_ctx = browser.new_context()
            pc = pc_ctx.new_page()
            pc.goto(f"http://127.0.0.1:{port}/play#{code}")
            pc.locator("#novaOnlineJoin").click()
            expect(phone.locator("#novaOnlineStatus")).to_have_text("Du bist am Zug.")
            def square(page, coord):
                return page.locator(f'#novaOnlineBoard [data-square="{coord}"]')

            # Emulate platforms which drop the compatibility click while retaining pointer events.
            phone.evaluate("""window.omitBoardClick=true;window.omittedBoardClicks=0;
              document.addEventListener('click',e=>{
                if(window.omitBoardClick&&e.detail>0&&e.target.closest('#novaOnlineBoard .sq')){
                  window.omittedBoardClicks++;e.stopImmediatePropagation();e.preventDefault();
                }
              },true);""")
            square(phone, "e2").tap()
            expect(square(phone, "e2")).to_have_attribute("aria-pressed", "true")
            expect(square(phone, "e4")).to_have_class(re.compile(r"\btarget\b"))
            square(phone, "e4").tap()
            expect(square(pc, "e4")).to_have_attribute("data-piece", "P")
            assert phone.evaluate("window.omittedBoardClicks >= 2")

            # Keyboard remains independent and retains the standard click activation path.
            for coord in ["e7", "e5"]:
                square(pc, coord).focus()
                square(pc, coord).press("Enter")
            expect(square(phone, "e5")).to_have_attribute("data-piece", "p")

            # Normal tap emits its compatibility click; never toggle the source twice.
            phone.evaluate("window.omitBoardClick=false")
            phone.get_by_role("button", name="Schachbrett im Vollbild anzeigen").click()
            square(phone, "g1").tap()
            expect(square(phone, "g1")).to_have_attribute("aria-pressed", "true")
            square(phone, "f3").tap()
            expect(square(pc, "f3")).to_have_attribute("data-piece", "N")
            print("PASS: direct Android-style touch without click, normal touch, fullscreen and keyboard:", variant)
            pc_ctx.close()
            phone_ctx.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
    local.shutdown()
