"""Verify the offline Duck bot through the served production-style /play/bot route."""
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright, expect


repo = Path(__file__).resolve().parents[1]
server_script = """
import { createServer } from 'node:http';
import { serveBrowserAsset } from './online-server/browser-static.js';
const server = createServer((req,res) => {
  if(!serveBrowserAsset(req,res))res.writeHead(404).end();
});
server.listen(0, '127.0.0.1', () => console.log(server.address().port));
"""
with subprocess.Popen(
    ["node", "--input-type=module", "-e", server_script],
    cwd=repo, stdout=subprocess.PIPE, text=True,
) as server:
    try:
        base = f"http://127.0.0.1:{int(server.stdout.readline().strip())}"
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width":1280,"height":780})
            page.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base+"/") else route.abort())
            response = page.goto(base+"/play/bot/")
            assert response.status == 200
            assert "connect-src 'self'" in response.headers["content-security-policy"]
            picker = page.locator("#variantSelect")
            button = page.locator("#launchGame")
            status = page.locator("#duckStatus")
            board = page.locator("#duckBoard")
            fullscreen = page.locator("#duckFullscreen")
            cell = lambda coord: board.locator(f'[data-square="{coord}"]')
            expect(picker.locator('option[value="duck"]')).to_have_count(1)
            picker.select_option("duck")
            expect(button).to_be_enabled()
            button.click()
            expect(board.locator("button")).to_have_count(64)
            assert page.evaluate("""() => [...document.querySelectorAll('#duckBoard img')]
                .every(img=>img.complete&&img.naturalWidth>0)""")
            assert board.locator(".sq").first.evaluate(
                """btn => getComputedStyle(btn).backgroundColor !== "rgba(0, 0, 0, 0)" """
            )
            for coord in ["e2","e4","e5"]:
                cell(coord).click()
            expect(status).to_have_text("Weiß · Figur ziehen")
            assert page.evaluate("JSON.parse(localStorage.getItem('schachnova.duck.bot.v1')).actions.length") == 4
            fullscreen.click()
            expect(status).to_be_hidden()
            expect(board).to_be_visible()
            page.keyboard.press("Escape")
            expect(status).to_be_visible()
            page.locator("#duckClose").click()
            expect(board).to_be_hidden()
            expect(button).to_be_visible()
            picker.select_option("standard")
            expect(button).to_be_enabled()
            browser.close()
    finally:
        server.terminate()
print("Real Chromium desktop: /play/bot/ selects Duck, bundled assets load, complete response, fullscreen/Esc and menu return pass.")
