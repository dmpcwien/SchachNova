"""Android asset view (touch) and standalone PC exercising real Extinction rooms."""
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
            expect(host.locator("#novaOnlineBoard > .sq")).to_have_count(8*rows)
            expect(pc.locator("#novaOnlineBoard > .sq")).to_have_count(8*rows)
            assert host.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
            return host,pc

        phone,pc=pair("extinction",8)
        expect(square(phone,"e1")).to_have_attribute("data-piece","K")
        expect(square(pc,"e7")).to_have_attribute("data-piece","p")
        expect(pc.locator('#onlineRulesMatch [data-rule-variant="extinction"], #onlineRulesMatch[data-rule-variant="extinction"]')).to_have_count(1)
        for i,(a,b) in enumerate([("e2","e4"),("d7","d5"),("e4","d5"),("d8","d5"),("b1","c3"),("a7","a6"),("c3","d5")]):
            move(phone if i%2==0 else pc,a,b)
        expect(status(phone)).to_have_text("Du gewinnst: Dem Gegner fehlt die letzte Figur einer Art.")
        expect(status(pc)).to_have_text("Du verlierst: Dir fehlt die letzte Figur einer Art.")
        expect(square(pc,"d5")).to_have_attribute("data-piece","N")
        expect(pc.locator("#onlinePocketsWhite")).to_be_hidden()
        assert phone.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
        assert not errors,errors
        print("PASS: Extinction Android–PC, authoritative queen elimination, online rules and layout.")
finally:
    if server:
        server.terminate()
        server.wait(timeout=10)
    static.shutdown()
