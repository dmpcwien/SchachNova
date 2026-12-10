"""Four independent browser contexts on the deployed UI, one from Android assets."""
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
    if server:
        assert "listening" in server.stdout.readline()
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
            p.set_default_timeout(12000)
            return p
        expect.set_options(timeout=12000)
        def app_open(p):
            p.goto(f"http://127.0.0.1:{static.server_port}/index.html",wait_until="domcontentloaded")
            if not p.locator('[data-mode="variants"]').is_visible():
                p.locator('[data-section="play"]').first.click()
            p.locator('[data-mode="variants"]').click()
            p.locator('#variantSelect').select_option('bughouse')
            p.locator('#variantOpponent').select_option('online')
            p.locator('#launchGame').click()
        def status(p): return p.locator("#tandemOnline [role=status]")
        def square(p,board,s): return p.locator(f'[data-tn-board={board}] [data-square={s}]')
        def tap(p,board,start,end):
            square(p,board,start).click()
            expect(square(p,board,end)).to_have_class(re.compile(r'\btn-target\b'))
            square(p,board,end).click()
        def wait_turn(p): expect(status(p)).to_contain_text("Du bist am Zug")
        def join_p(p,code,seat):
            p.goto(base+"/play/tandem/#"+code,wait_until="domcontentloaded",timeout=45000)
            expect(p.locator("#tandemJoinCode")).to_have_value(code)
            p.locator("#tandemJoinSeat").select_option(seat)
            p.get_by_role("button",name="Beitreten",exact=True).click()
        host=page(True); app_open(host)
        host.get_by_role("button",name="Einladung erstellen").click()
        expect(status(host)).to_have_text("Warte auf 3 weitere Personen.")
        code=host.locator("#tandemInviteCode").text_content()
        assert re.fullmatch(r"[A-F0-9]{10}",code)
        guest=page()
        join_p(guest,code,"Ab")
        expect(status(guest)).to_have_text("Warte auf 2 weitere Personen.")
        guest.get_by_role("button",name="Raum verlassen").click()
        guest.get_by_role("button",name="Bestätigen").click()
        expect(status(guest)).to_contain_text("Einladung verlassen")
        expect(status(host)).to_have_text("Warte auf 3 weitere Personen.")
        ab,bw,bb=page(),page(),page()
        join_p(ab,code,"Ab"); join_p(bw,code,"Bw"); join_p(bb,code,"Bb")
        wait_turn(host); wait_turn(bw)
        expect(status(ab)).to_have_text("Gegner ist am Zug.")
        assert host.locator('[data-tn-board="B"]').is_hidden()
        assert bb.locator('[data-tn-board="A"]').is_visible() and bb.locator('[data-tn-board="B"]').is_visible()
        bounds=host.locator('[data-tn-board="A"] .tn-board').bounding_box()
        assert bounds["width"]<=360 and abs(bounds["width"]-bounds["height"])<1
        host.get_by_role("button",name="Brett im Vollbild").click()
        expect(host.locator("#tandemOnline .tn-header")).to_be_hidden()
        assert host.evaluate("schachNovaGoBack()")
        expect(host.locator("#tandemOnline .tn-header")).to_be_visible()
        tap(host,"A","e2","e4")
        tap(bw,"B","d2","d4")
        wait_turn(ab); wait_turn(bb)
        tap(ab,"A","d7","d5")
        tap(bb,"B","e7","e5")
        wait_turn(host); wait_turn(bw)
        tap(host,"A","e4","d5")
        tap(bw,"B","d4","e5")
        wait_turn(bb); wait_turn(ab)
        expect(bb.locator('[data-tn-board=B] [data-tn-pocket=bP]')).to_have_attribute("aria-label","Bauer in schwarzer Reserve: 1")
        expect(ab.locator('[data-tn-board=A] [data-tn-pocket=bP]')).to_be_enabled()
        expect(host.locator('[data-tn-board=A] [data-tn-pocket=bP]')).to_be_disabled()
        bb.reload(wait_until="domcontentloaded")
        bb.get_by_role("button",name="Letzte Tandempartie fortsetzen").click()
        wait_turn(bb)
        expect(square(bb,"B","e5")).to_have_attribute("data-piece","wP")
        bb.locator('[data-tn-board=B] [data-tn-pocket=bP]').click()
        square(bb,"B","e6").click()
        expect(square(bw,"B","e6")).to_have_attribute("data-piece","bP")
        ab.locator('[data-tn-board=A] [data-tn-pocket=bP]').click()
        square(ab,"A","d6").click()
        expect(square(host,"A","d6")).to_have_attribute("data-piece","bP")
        host.get_by_role("button",name="Brett B",exact=True).click()
        expect(square(host,"B","e6")).to_be_visible()
        bb.get_by_role("button",name="Aufgeben").click()
        bb.get_by_role("button",name="Bestätigen").click()
        expect(status(host)).to_have_text("Das andere Team gewinnt · Brett B · Aufgabe")
        expect(status(ab)).to_have_text("Dein Team gewinnt · Brett B · Aufgabe")
        expect(status(bw)).to_have_text("Dein Team gewinnt · Brett B · Aufgabe")
        expect(status(bb)).to_have_text("Das andere Team gewinnt · Brett B · Aufgabe")
        assert not errors,errors
        print("PASS: four isolated Android/PC profiles; seats, both transfers, two drops, reconnect, 360 px, fullscreen and joint result.")
finally:
    if server:
        server.terminate()
        server.wait(timeout=10)
    static.shutdown()
