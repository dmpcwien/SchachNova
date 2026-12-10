"""Online rules card on mobile asset and PC pages, including room and Tandem."""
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
        def page(width=1280, mobile=False):
            ctx=browser.new_context(ignore_https_errors=bool(proxy),viewport={"width":width,"height":800},has_touch=mobile,is_mobile=mobile)
            if mobile and not remote:
                ctx.add_init_script(fr"""const WS=window.WebSocket;window.WebSocket=class extends WS{{constructor(url){{super(url.startsWith('wss://schachnova-')?url.replace(/^wss:\/\/[^/]+/,'ws://127.0.0.1:{port}'):url);}}}};""")
            p=ctx.new_page()
            p.on("pageerror",lambda e: errors.append(str(e)))
            p.set_default_timeout(12000)
            return p
        expect.set_options(timeout=12000)
        def app_open(p):
            p.goto(f"http://127.0.0.1:{static.server_port}/index.html",wait_until="domcontentloaded")
            expect(p.locator("#onlineRulesLobby .nova-rule-card")).to_be_hidden()
            p.locator('[data-nova-jump=online]').first.evaluate("(el) => el.click()")
        def verify_all(p):
            select=p.locator("#onlineVariant")
            expect(select.locator('option[value="duck"]')).to_have_count(1)
            ids=select.locator("option").evaluate_all("(opts)=>opts.map(o=>o.value)")
            assert len(ids)>=17
            rule_card=p.locator("#onlineRulesLobby .nova-rule-card")
            for variant in ids:
                select.select_option(variant)
                expect(rule_card).to_have_attribute("data-rule-variant",variant)
                expect(rule_card.locator("h4")).not_to_have_count(0)
                expect(rule_card).not_to_contain_text("keine geprüfte")
            return select,rule_card
        phone=page(360,True); app_open(phone)
        select,card=verify_all(phone)
        select.select_option("standard")
        expect(card.locator("h3")).to_have_text("Spielregeln · Klassisch")
        viewport=card.locator(".nova-rule-scroll")
        viewport.scroll_into_view_if_needed()
        assert viewport.evaluate("(e) => e.scrollHeight > e.clientHeight")
        before=phone.evaluate("window.scrollY")
        viewport.hover()
        phone.mouse.wheel(0,100)
        phone.wait_for_function("() => document.querySelector('#onlineRulesLobby .nova-rule-scroll').scrollTop > 0")
        assert abs(phone.evaluate("window.scrollY")-before)<2
        select.select_option("duck")
        assert viewport.evaluate("(e) => e.scrollTop") == 0
        expect(card).to_contain_text("Erst Figur, dann Ente")
        assert phone.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        phone.locator("#novaOnlineColor").select_option("white")
        phone.locator("#novaOnlineCreate").click()
        expect(phone.locator("#novaOnlineStatus")).to_contain_text("Warte auf deinen Mitspieler")
        code=phone.locator("#novaOnlineCode").input_value()
        pc=page()
        pc.goto(base+"/play#"+code,wait_until="domcontentloaded",timeout=45000)
        pc_select,pc_card=verify_all(pc)
        pc_select.select_option("standard")
        expect(pc_card).to_contain_text("Schachmatt setzen")
        pc.locator("#novaOnlineJoin").click()
        room=pc.locator("#onlineRulesMatch details")
        expect(room).to_have_attribute("data-rule-variant","duck")
        expect(room.locator("summary")).to_have_text("Spielregeln · Entenschach")
        assert not room.evaluate("(e) => e.open")
        room.locator("summary").click()
        expect(room.locator(".nova-rule-scroll")).to_be_visible()
        expect(room).to_contain_text("Erst Figur, dann Ente")
        phone.locator("#onlineRulesMatch summary").click()
        expect(phone.locator("#onlineRulesMatch .nova-rule-scroll")).to_be_visible()
        phone.locator("#novaOnlineFullscreen").click()
        expect(phone.locator("#onlineRulesMatch .nova-rule-scroll")).to_be_hidden()
        assert phone.evaluate("schachNovaGoBack()")
        expect(phone.locator("#onlineRulesMatch .nova-rule-scroll")).to_be_visible()
        small=page(320,True); app_open(small)
        small.evaluate("document.documentElement.style.fontSize = '120%'")
        expect(small.locator("#onlineRulesLobby .nova-rule-card")).to_be_visible()
        assert small.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        small.locator("[data-tandem-online]").click()
        expect(small.locator("#tandemOnline .nova-rule-card:visible")).to_contain_text("Figuren weitergeben")
        assert small.locator("#tandemOnline").evaluate("(e)=>e.scrollWidth<=e.clientWidth")
        desktop=page()
        desktop.goto(base+"/play/tandem/",wait_until="domcontentloaded",timeout=45000)
        expect(desktop.locator("#tandemOnline .nova-rule-card:visible")).to_contain_text("Zwei Bretter, ein Team")
        assert not errors,errors
        print("PASS: online rules for all 17 dropdown variants + Tandem, independent scrolling & reset, 320/360 px and PC, actual joined room and board-only fullscreen.")
finally:
    if server:
        server.terminate()
        server.wait(timeout=10)
    static.shutdown()
