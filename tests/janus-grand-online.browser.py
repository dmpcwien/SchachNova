"""Android asset view (touch) and standalone PC exercising real Janus/Grand rooms."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os,re,socket,subprocess,threading,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
server_path=Path(os.environ.get("CHESS_TEST_SERVER", ROOT/"online-server")).resolve()
with socket.socket() as test:
    test.bind(("127.0.0.1",0))
    port=test.getsockname()[1]
remote=os.environ.get("CHESS_TEST_REMOTE")
base=remote or f"http://127.0.0.1:{port}"

class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
static=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"app/src/main/assets"))
threading.Thread(target=static.serve_forever,daemon=True).start()
server=None if remote else subprocess.Popen(["node","server.js"],cwd=server_path,env={**os.environ,"PORT":str(port)},stdout=subprocess.PIPE,text=True)
try:
    if server: assert "listening" in server.stdout.readline()
    assert urllib.request.urlopen(base+"/healthz",timeout=60).status==200
    with sync_playwright() as pw:
        launch={"args":["--no-sandbox","--disable-dev-shm-usage"]}
        if os.environ.get("CHROMIUM_PATH"): launch["executable_path"]=os.environ["CHROMIUM_PATH"]
        proxy=remote and os.environ.get("CHESS_TEST_PROXY")
        if proxy: launch["proxy"]={"server":proxy,"bypass":"127.0.0.1,localhost"}
        browser=pw.chromium.launch(**launch)
        errors=[]
        def page(mobile=False):
            ctx=browser.new_context(ignore_https_errors=bool(proxy),viewport={"width":360,"height":780} if mobile else {"width":1250,"height":840},has_touch=mobile,is_mobile=mobile)
            if mobile and not remote:
                ctx.add_init_script(fr"""const WS=window.WebSocket;window.WebSocket=class extends WS{{constructor(url){{super(url.startsWith('wss://schachnova-')?url.replace(/^wss:\/\/[^/]+/,'ws://127.0.0.1:{port}'):url);}}}};""")
            p=ctx.new_page()
            p.on("pageerror",lambda e: errors.append(str(e)))
            p.set_default_timeout(53000 if remote else 12000)
            return p
        expect.set_options(timeout=53000 if remote else 12000)
        def app_open(p,variant):
            p.goto(f"http://127.0.0.1:{static.server_port}/index.html",wait_until="domcontentloaded")
            if not p.locator('[data-mode="variants"]').is_visible():
                p.locator('[data-section="play"]').first.click()
            p.locator('[data-mode="variants"]').click()
            if variant=="janus":
                p.locator('[data-variant-shortcut="janus"]').click()
                expect(p.locator("#variantSelect")).to_have_value("janus")
                expect(p.locator("#rectPreview")).to_be_hidden()
            else:
                p.locator('#variantSelect').select_option(variant)
            expect(p.locator('#variantOpponent option[value="online"]:not([disabled])')).to_have_count(1)
            p.locator('#variantOpponent').select_option('online')
            p.locator('#launchGame').click()
            expect(p.locator("#onlineVariant")).to_have_value(variant)
            expect(p.locator("#onlineRulesLobby > .nova-rule-card")).to_have_attribute("data-rule-variant",variant)
        def square(p,coord):
            return p.locator(f'#novaOnlineBoard [data-square="{coord}"]')
        def status(p): return p.locator("#novaOnlineStatus")
        def move(p,src,dst):
            expect(status(p)).to_have_text("Du bist am Zug.")
            square(p,src).click()
            expect(square(p,dst)).to_have_class(re.compile(r'\btarget\b'))
            square(p,dst).click()
        def pair(variant,rows):
            host=page(True); app_open(host,variant)
            host.locator("#novaOnlineColor").select_option("white")
            host.locator("#novaOnlineCreate").click()
            expect(status(host)).to_contain_text("Warte auf deinen Mitspieler")
            code=host.locator("#novaOnlineCode").input_value()
            pc=page()
            pc.goto(base+"/play#"+code,wait_until="domcontentloaded",timeout=65000)
            pc.locator("#novaOnlineJoin").click()
            expect(host.locator("#novaOnlineBoard > .sq")).to_have_count(10*rows)
            expect(pc.locator("#novaOnlineBoard > .sq")).to_have_count(10*rows)
            assert host.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
            return host,pc
        phone,pc=pair("janus",8)
        expect(square(phone,"b1")).to_have_attribute("data-piece","J")
        expect(square(pc,"b1")).to_have_attribute("aria-label","b1, Janus Weiß")
        expect(square(pc,"b1").locator("img")).to_have_attribute("src","pieces/wA.svg")
        for idx,(a,b) in enumerate([("b1","a3"),("j7","j6"),("c1","b3"),("j6","j5"),("c2","c3"),
                                    ("a7","a6"),("d1","c2"),("a6","a5"),("e1","b1")]):
            move(phone if idx%2==0 else pc,a,b)
        expect(square(pc,"b1")).to_have_attribute("data-piece","K")
        expect(square(pc,"c1")).to_have_attribute("data-piece","R")
        phone.context.close(); pc.context.close()

        phone,pc=pair("grand",10)
        expect(square(phone,"a10")).to_have_attribute("data-piece","r")
        expect(square(pc,"f2")).to_have_attribute("aria-label","f2, Marschall Weiß")
        expect(square(pc,"g2")).to_have_attribute("aria-label","g2, Kardinal Weiß")
        move(phone,"e3","e5")
        move(pc,"h8","h6")
        move(phone,"e5","e6")
        move(pc,"d8","d6")
        move(phone,"e6","d7")
        expect(square(pc,"d6")).to_have_attribute("data-piece",".")
        expect(square(pc,"d7")).to_have_attribute("data-piece","P")
        pc.reload(wait_until="domcontentloaded")
        pc.locator("#novaOnlineResume").click()
        expect(square(pc,"d7")).to_have_attribute("data-piece","P")
        phone.get_by_role("button",name="Schachbrett im Vollbild anzeigen").click()
        expect(phone.locator("#novaOnlineHeader")).to_be_hidden()
        assert phone.evaluate("schachNovaGoBack()")
        expect(phone.locator("#novaOnlineHeader")).to_be_visible()
        phone.context.close(); pc.context.close()

        phone,pc=pair("grand",10)
        before=[("j3","j5"),("i8","i6"),("j5","i6"),("i9","j7"),("j1","j5"),
                ("a8","a7"),("j5","i5"),("j7","i5"),("i6","i7"),("a7","a6")]
        for idx,(a,b) in enumerate(before): move(phone if idx%2==0 else pc,a,b)
        for src,dst,reply in [("i7","i8",("a6","a5")),("i8","i9",("a5","a4"))]:
            move(phone,src,dst)
            d=phone.locator("#novaOnlinePromotion")
            expect(d).to_be_visible()
            expect(d.get_by_role("button",name="Turm",exact=True)).to_be_visible()
            expect(d.get_by_role("button",name="Dame",exact=True)).to_be_hidden()
            d.get_by_role("button",name="Bauer bleibt Bauer",exact=True).click()
            expect(square(pc,dst)).to_have_attribute("data-piece","P")
            move(pc,*reply)
        move(phone,"i9","i10")
        expect(phone.locator("#novaOnlinePromotion")).to_be_hidden()
        expect(square(pc,"i10")).to_have_attribute("data-piece","R")
        assert not errors,errors
        print("PASS: real Janus and Grand cross-play, Janus compound & castling, Grand 100 squares & en passant, rule cards, resume and fullscreen.")
finally:
    if server:
        server.terminate()
        server.wait(timeout=10)
    static.shutdown()
