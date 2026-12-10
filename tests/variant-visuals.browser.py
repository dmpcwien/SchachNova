"""Normal and variant routes, real artwork equality and animation calls."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright,expect

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

assets=Path(__file__).resolve().parents[1]/"app/src/main/assets"
with ThreadingHTTPServer(("127.0.0.1",0),partial(Quiet,directory=assets)) as server:
    Thread(target=server.serve_forever,daemon=True).start()
    url=f"http://127.0.0.1:{server.server_port}/index.html"
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page=browser.new_page(viewport={"width":360,"height":820},has_touch=True,is_mobile=True,reduced_motion="no-preference")
        page.add_init_script("""window.motions=[]; const original=Element.prototype.animate;
        Element.prototype.animate=function(frames, opts) {
          if(this.classList.contains('nova-motion-sprite'))
            motions.push({kind:this.dataset.motionKind,src:this.querySelector('img')?.src,frames,opts});
          return original.call(this,frames,opts);
        };""")
        errors=[];page.on("pageerror",lambda e: errors.append(str(e)))
        page.goto(url)
        page.locator('[data-nova-jump="play"]').click()
        page.locator('[data-mode="human"]').click()
        page.locator('#launchGame').click()
        normal=page.locator('#board .sq').nth(52).locator('img')
        expect(normal).to_be_visible()
        page.wait_for_function("document.querySelectorAll('#board .sq')[52].querySelector('img').src.startsWith('data:image/svg')")
        png_src=normal.get_attribute('src')
        page.locator('#board .sq').nth(52).tap()
        page.locator('#board .sq').nth(36).tap()
        page.wait_for_function("motions.length>=1")
        baseline=page.evaluate("motions.at(-1).opts.easing")
        page.reload()
        def variant(name):
            page.locator('#novaPlaySection [data-mode="variants"]').evaluate("(el) => el.click()")
            page.locator("#variantSelect").select_option(name)
            page.locator("#variantOpponent").select_option("local")
            page.locator("#launchGame").evaluate("(el) => el.click()")
            expect(page.locator("#novaAdvancedVariantScreen")).to_be_visible(timeout=12000)
        sq=lambda name:page.locator('#nvBoard [data-square="'+name+'"]')
        def motion(*squares):
            page.evaluate("motions.length=0")
            for name in squares:sq(name).tap()
            page.wait_for_function("motions.length>=1")
            return page.evaluate("motions")
        variant("crazyhouse")
        expect(sq("e2").locator("img")).to_have_attribute("src",png_src)
        first=motion("e2","e4")
        assert first[0]["src"]==png_src and first[0]["opts"]["easing"]==baseline
        motion("d7","d5")
        assert [x["kind"] for x in motion("e4","d5")]==["piece","captured"]
        motion("d8","d5")
        pocket=page.get_by_role("button",name="Weiß · Bauer einsetzen",exact=True)
        assert pocket.locator('img').bounding_box()["width"] <= 30
        assert pocket.bounding_box()["height"] <= 49
        pocket.tap()
        drop=motion("e2")
        assert drop[0]["src"]==png_src
        expect(sq("e2")).to_have_attribute("aria-label","e2 · Weiß · Bauer")
        page.wait_for_function("document.querySelectorAll('.nova-motion-sprite').length===0")
        if os.getenv("SCHACH_VISUAL_SNAPSHOT"):
            page.screenshot(path=os.environ["SCHACH_VISUAL_SNAPSHOT"])
        page.get_by_role("button",name="Zurück",exact=True).last.click()
        variant("shogi")
        expect(page.locator('#nvBoard .nova-special').first).to_be_visible()
        expect(page.locator('#nvBoard button')).to_have_count(81)
        assert page.locator('#nvBoard').bounding_box()["width"]<=360
        page.get_by_role("button",name="Zurück",exact=True).last.click()
        assert page.evaluate("SchachNovaDuck.open()")
        duck=lambda name:page.locator('#duckBoard [data-square="'+name+'"]')
        expect(duck('e2').locator("img")).to_have_attribute("src",png_src)
        duck("e2").tap();duck("e4").tap();duck("c3").tap()
        expect(duck("c3").locator(".nova-duck-sprite")).to_be_visible()
        duck("e7").tap();duck("e5").tap()
        page.evaluate("motions.length=0")
        duck("c5").tap()
        page.wait_for_function("motions.some(m=>m.src?.endsWith('/pieces/duck.svg'))")
        expect(duck("c5").locator(".nova-duck-sprite")).to_be_visible()
        assert not errors,errors
        browser.close()
    server.shutdown()
print("Standard sprites, Crazyhouse slide/capture/drop, Shogi distinct pieces, Duck glide verified.")
