"""Run with Playwright and Chromium (set CHROMIUM_PATH to use a system binary)."""
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright, expect


def assert_fit(page, board_id, ratio):
    board = page.locator(board_id)
    expect(board).to_be_visible()
    page.wait_for_function("(id)=>{const r=document.querySelector(id).getBoundingClientRect();return Math.abs(r.x+r.width/2-innerWidth/2)<=2}", arg=board_id, timeout=3000)
    bounds = board.bounding_box()
    viewport = page.viewport_size
    assert bounds["x"] >= 0 and bounds["y"] >= 0, bounds
    assert bounds["x"] + bounds["width"] <= viewport["width"] + 1, bounds
    assert bounds["y"] + bounds["height"] <= viewport["height"] + 1, bounds
    assert abs(bounds["width"] / bounds["height"] - ratio) < 0.02, bounds
    assert bounds["height"] > min(viewport.values()) * .77, bounds
    assert abs(bounds["x"] + bounds["width"] / 2 - viewport["width"] / 2) <= 2, bounds


assets = Path(__file__).resolve().parents[1] / "app/src/main/assets"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


with ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QuietHandler, directory=assets)) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width": 360, "height": 780}, is_mobile=True, has_touch=True)
            page.set_default_timeout(6000)
            page.add_init_script("window.immersiveCalls=[]; window.AndroidBoardView={setImmersive:enabled=>immersiveCalls.push(enabled)}")
            page.goto(f"http://127.0.0.1:{server.server_port}/index.html")
            page.locator('[data-nova-jump="play"]').click()
            page.locator('[data-mode="human"]').click()
            page.locator('#launchGame').click()
            page.locator('#localFullscreenToggle').click()
            assert_fit(page, "#board", 1)
            expect(page.locator("#gameScreen .local-player-bar").first).to_be_hidden()
            expect(page.locator("#gameScreen #backHome")).to_be_hidden()
            page.locator('#board .sq').nth(52).tap()
            page.locator('#board .sq').nth(36).tap()
            assert page.locator('#board .sq').nth(36).locator("img").count() == 1
            page.set_viewport_size({"width": 780, "height": 360})
            page.wait_for_function("document.querySelector('#board').offsetWidth >= 350 && document.querySelector('#board').offsetWidth <= 355")
            assert_fit(page, "#board", 1)
            page.evaluate("showPromotion(()=>{})")
            assert page.evaluate("schachNovaGoBack()")
            expect(page.locator("#promotionDialog")).to_be_hidden()
            expect(page.locator("#gameScreen.nova-board-only")).to_be_visible()
            assert page.evaluate("schachNovaGoBack()")
            expect(page.locator("#localFullscreenToggle")).to_be_focused()
            assert page.evaluate("immersiveCalls") == [True, False]
            assert page.locator('#board .sq').nth(36).locator("img").count() == 1

            page.set_viewport_size({"width": 412, "height": 640})
            assert page.evaluate("schachNovaGoBack()")
            page.reload()
            page.locator('#novaQuickBot').click()
            page.locator('#launchGame').click()
            page.locator('#localFullscreenToggle').click()
            assert_fit(page, "#board", 1)
            page.keyboard.press("Escape")
            expect(page.locator('#localFullscreenToggle')).to_be_focused()
            page.evaluate("schachNovaGoBack()")

            page.locator('[data-rect-preview="capablanca"]').evaluate("(button)=>button.click()")
            rect_full = page.locator("#rectPreview .local-fullscreen-toggle")
            rect_full.click()
            assert_fit(page, "#rectPreviewBoard", 1.25)
            expect(page.locator("#rectPreview .rect-preview-square")).to_have_count(80)
            page.locator("#rectPreviewBoard button[aria-label='e2: P']").tap()
            page.locator("#rectPreviewBoard button[aria-label='e4']").tap()
            expect(page.locator("#rectPreviewBoard button[aria-label='e4: P']")).to_be_visible()
            page.locator(".nova-fullscreen-exit").click()
            expect(rect_full).to_be_focused()
            assert page.evaluate("schachNovaGoBack()")
            expect(page.locator("#rectPreview")).to_be_hidden()

            page.reload()
            page.locator('[data-nova-jump="simultan"]').click()
            page.locator("#simultanStart").click()
            expect(page.locator("#simultanBoard .simultan-square")).to_have_count(64)
            page.locator("#simultanPanel .local-fullscreen-toggle").click()
            assert_fit(page, "#simultanBoard", 1)
            expect(page.locator("#simultanGrid")).to_be_hidden()
            assert page.evaluate("schachNovaGoBack()")
            expect(page.locator("#simultanGrid")).to_be_visible()
            expect(page.locator("#simultanPanel .local-fullscreen-toggle")).to_be_focused()
            browser.close()
    finally:
        server.shutdown()
print("Real Chromium: local, bot, 10×8, Simultan, layout rotation, moves and Back passed")
