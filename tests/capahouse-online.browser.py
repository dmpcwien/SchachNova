"""Android asset view (touch) and standalone PC exercising real Capahouse rooms."""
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

        phone,pc=pair("capahouse",8)
        expect(square(phone,"c1")).to_have_attribute("data-piece","A")
        expect(square(pc,"h8")).to_have_attribute("aria-label","h8, Kanzler Schwarz")
        expect(pc.locator('#onlineRulesMatch [data-rule-variant="capahouse"], #onlineRulesMatch[data-rule-variant="capahouse"]')).to_have_count(1)
        for i,(a,b) in enumerate([("c1","b3"),("c8","b6"),("b3","a5"),("h7","h6"),("a5","b6"),("h6","h5")]):
            move(phone if i%2==0 else pc,a,b)
        white_hand=phone.locator('#onlinePocketsWhite [data-drop-piece="A"]')
        expect(white_hand).to_have_accessible_name("Erzbischof · Weiß · 1 · Einsetzen")
        expect(pc.locator('#onlinePocketsWhite [data-drop-piece="A"]')).to_be_disabled()
        phone.reload(wait_until="domcontentloaded")
        if not phone.locator('#novaOnlineResume').is_visible():
            if not phone.locator('[data-mode="online"]').is_visible():
                phone.locator('[data-section="play"]').first.click()
            phone.locator('[data-mode="online"]').click()
        phone.locator('#novaOnlineResume').click()
        expect(white_hand).to_be_enabled()
        white_hand.tap()
        expect(square(phone,"f3")).to_have_class(re.compile(r'\btarget\b'))
        square(phone,"f3").tap()
        expect(square(pc,"f3")).to_have_attribute("data-piece","A")
        expect(pc.locator('#onlinePocketsWhite')).to_be_hidden()
        assert phone.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        assert not errors,errors
        print("PASS: real Capahouse Android–PC, compound capture into reserve, reconnect, touch drop, shared board, rules and 360px layout.")
finally:
    if server:
        server.terminate()
        server.wait(timeout=10)
    static.shutdown()
