"""Two independent app browsers, real server, plus authenticated resume and resignation."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os,re,socket,subprocess,threading,urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[1]
server_path=Path(os.environ.get("CHESS_TEST_SERVER", ROOT/"online-server")).resolve()
def free_port():
 with socket.socket() as s:
  s.bind(('127.0.0.1',0))
  return s.getsockname()[1]
port=free_port()
remote=os.environ.get("CHESS_TEST_REMOTE")
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
static=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ROOT/"app/src/main/assets"))
threading.Thread(target=static.serve_forever,daemon=True).start()
server=None if remote else subprocess.Popen(["node","server.js"],cwd=server_path,env={**os.environ,"PORT":str(port)},stdout=subprocess.PIPE,text=True)
try:
 if server:
  assert "listening" in server.stdout.readline()
 assert urllib.request.urlopen((remote or f"http://127.0.0.1:{port}")+"/healthz",timeout=60).status==200
 with sync_playwright() as pw:
  bin=os.environ.get("CHROMIUM_PATH")
  browser_options={"executable_path":bin} if bin else {}
  if remote and os.environ.get("CHESS_TEST_PROXY"):
   browser_options["proxy"]={"server":os.environ["CHESS_TEST_PROXY"],"bypass":"127.0.0.1,localhost"}
  b=pw.chromium.launch(args=["--no-sandbox","--disable-dev-shm-usage"],**browser_options)
  def go_online(p):
   trigger=p.locator('[data-nova-jump=online]')
   if not trigger.is_visible():p.locator('.nova-more-modes > summary').click()
   trigger.click()
  def open_app():
   ctx=b.new_context(ignore_https_errors=bool(os.environ.get("CHESS_TEST_PROXY")),viewport={"width":360,"height":800},has_touch=True,is_mobile=True,reduced_motion="reduce")
   if not remote:ctx.add_init_script(f"""const WS=window.WebSocket;window.WebSocket=class extends WS{{constructor(url){{super(url.startsWith('wss://schachnova-')?'ws://127.0.0.1:{port}/game':url);}}}};""")
   p=ctx.new_page()
   p.set_default_timeout(12000)
   expect.set_options(timeout=12000)
   p.goto(f"http://127.0.0.1:{static.server_port}/index.html",wait_until="domcontentloaded")
   go_online(p)
   return p
  w,black=open_app(),open_app()
  w.locator('#novaOnlineColor').select_option('white')
  w.get_by_role('button',name='Einladung erstellen').click()
  expect(w.locator('#novaOnlineStatus')).to_contain_text('Warte auf deinen Mitspieler')
  code=w.locator('#novaOnlineCode').input_value()
  assert re.fullmatch('[0-9A-F]{10}',code)
  black.locator('#novaOnlineJoinCode').fill(code.lower())
  black.get_by_role('button',name='Beitreten').click()
  expect(w.locator('#novaOnlineStatus')).to_have_text('Du bist am Zug.')
  expect(black.locator('#novaOnlineStatus')).to_have_text('Dein Mitspieler ist am Zug.')
  for p in (w,black):
   expect(p.locator('#novaOnlineBoard > .sq')).to_have_count(64)
   assert p.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
  assert w.locator('#novaOnlineBoard > .sq').first.get_attribute('data-square')=="a8"
  assert black.locator('#novaOnlineBoard > .sq').first.get_attribute('data-square')=="h1"
  def click(p,s):p.locator(f'#novaOnlineBoard [data-square="{s}"]').click()
  def piece(p,s,f):expect(p.locator(f'#novaOnlineBoard [data-square="{s}"]')).to_have_attribute('data-piece',f)
  click(black,'e7');click(black,'e5');piece(black,'e7','p')
  w.get_by_role('button',name='Schachbrett im Vollbild anzeigen').click()
  expect(w.locator('#novaOnlineBoard')).to_be_visible()
  click(w,'e2');click(w,'e4')
  piece(black,'e4','P');piece(w,'e2','.')
  assert w.evaluate("schachNovaGoBack()")
  expect(w.locator('#novaOnlineHeader')).to_be_visible()
  click(black,'e7');click(black,'e5');piece(w,'e5','p')
  black.locator('#novaOnlineBack').click()
  expect(w.locator('#novaOnlineStatus')).to_contain_text('Gegner offline')
  go_online(black)
  black.get_by_role('button',name='Letzte Online-Partie fortsetzen').click()
  expect(black.locator('#novaOnlineStatus')).to_have_text('Dein Mitspieler ist am Zug.')
  piece(black,'e4','P');piece(black,'e5','p')
  black.get_by_role('button',name='Aufgeben',exact=True).click()
  black.get_by_role('button',name='Ja, aufgeben').click()
  expect(w.locator('#novaOnlineStatus')).to_contain_text('Du gewinnst')
  expect(black.locator('#novaOnlineStatus')).to_contain_text('Du verlierst')
  w.get_by_role('button',name='Neue Partie').click()
  w.get_by_role('button',name='Einladung erstellen').click()
  w.get_by_role('button',name='Einladung verwerfen').click()
  expect(w.locator('#novaOnlineStatus')).to_have_text('Einladung verworfen.')
  print('PASS: two devices, correct colors/orientation, real authoritative moves and turns, fullscreen, reconnect, resignation and cancel.')
finally:
 static.shutdown()
 if server:
  server.terminate()
  server.wait(timeout=10)
