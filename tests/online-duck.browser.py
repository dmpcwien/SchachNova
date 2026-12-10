"""Mobile app view against the standalone desktop /play interface, using a real rules server."""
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
   if not p.locator('[data-mode="variants"]').is_visible():
    p.locator('[data-section="play"]').first.click()
   p.locator('[data-mode="variants"]').click()
   p.locator('#variantSelect').select_option('duck')
   expect(p.locator('#variantOpponent option[value="online"]:not([disabled])')).to_have_count(1)
   p.locator('#variantOpponent').select_option('online')
   p.locator('#launchGame').click()
  def open_app():
   ctx=b.new_context(ignore_https_errors=bool(os.environ.get("CHESS_TEST_PROXY")),viewport={"width":360,"height":800},has_touch=True,is_mobile=True,reduced_motion="reduce")
   if not remote:ctx.add_init_script(f"""const WS=window.WebSocket;window.WebSocket=class extends WS{{constructor(url){{super(url.startsWith('wss://schachnova-')?'ws://127.0.0.1:{port}/game':url);}}}};""")
   ctx.add_init_script("""(() => {
    const send = WebSocket.prototype.send;
    let held = null;
    WebSocket.prototype.send = function(data) {
     try {
      const m = JSON.parse(data);
      if (window.__holdDuckSend && m.type === 'move' && String(m.uci).includes(',')) {
       held = [this, data]; return;
      }
     } catch {}
     return send.call(this, data);
    };
    window.__releaseDuckSend = alternate => {
     if (!held) return false;
     const [ws, data] = held; held = null;
     if (alternate) {
      const bad = JSON.parse(data); bad.uci = bad.uci.split(',')[0] + ',' + alternate;
      send.call(ws, JSON.stringify(bad));
     } else send.call(ws,data);
     return true;
    };
   })();""")
   p=ctx.new_page()
   p.set_default_timeout(53000 if remote else 12000)
   expect.set_options(timeout=53000 if remote else 12000)
   p.goto(f"http://127.0.0.1:{static.server_port}/index.html",wait_until="domcontentloaded")
   go_online(p)
   return p

  phone = open_app()
  expect(phone.locator('#onlineVariant')).to_have_value('duck')
  phone.locator('#novaOnlineColor').select_option('white')
  phone.locator('#novaOnlineCreate').click()
  expect(phone.locator('#novaOnlineStatus')).to_contain_text('Warte auf deinen Mitspieler')
  code=phone.locator('#novaOnlineCode').input_value()
  ctx=b.new_context(ignore_https_errors=bool(os.environ.get("CHESS_TEST_PROXY")),viewport={"width":1280,"height":820})
  desktop=ctx.new_page()
  errors=[]
  for p in (phone,desktop):
   p.on('pageerror',lambda error: errors.append(str(error)))
  base=remote or f'http://127.0.0.1:{port}'
  desktop.goto(base+'/play#'+code,wait_until='domcontentloaded')
  desktop.locator('#novaOnlineJoin').click()
  expect(desktop.locator('#novaOnlineSide')).to_contain_text('Entenschach')
  expect(phone.locator('#novaOnlineStatus')).to_contain_text('Du bist am Zug')
  def square(p, coord):
   return p.locator(f'#novaOnlineBoard [data-square="{coord}"]')
  def tap(p, src, dest):
   square(p,src).click()
   expect(square(p,dest)).to_have_class(re.compile(r'\btarget\b'))
   square(p,dest).click()
  phone.get_by_role('button',name='Schachbrett im Vollbild anzeigen').click()
  expect(phone.locator('#novaOnlineHeader')).to_be_hidden()
  tap(phone,'e2','e4')
  expect(square(phone,'e4')).to_have_attribute('data-piece','P')
  expect(square(phone,'d5')).to_have_class(re.compile(r'\bduck-target\b'))
  expect(square(desktop,'e2')).to_have_attribute('data-piece','P')
  expect(square(desktop,'e4')).to_have_attribute('data-piece','.')
  # Cancel inside fullscreen, then make the actual two-step move.
  assert phone.evaluate('schachNovaGoBack()')
  expect(phone.locator('#novaOnlineHeader')).to_be_hidden()
  expect(square(phone,'e2')).to_have_attribute('data-piece','P')
  tap(phone,'e2','e4')
  phone.evaluate("window.__holdDuckSend = true")
  square(phone,'d5').tap()
  # Deliberately hold the real frame: the local marker must stay at the exact
  # chosen cell even while the server hasn't received or accepted the turn.
  expect(square(phone,'d5')).to_have_attribute('data-piece','*',timeout=2000)
  expect(square(phone,'e4')).to_have_attribute('data-piece','P',timeout=2000)
  expect(square(desktop,'e4')).to_have_attribute('data-piece','.')
  assert phone.evaluate("window.__releaseDuckSend()")
  phone.evaluate("window.__holdDuckSend = false")
  expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
  expect(square(desktop,'d5')).to_have_attribute('data-piece','*')
  expect(desktop.locator('#novaOnlineStatus')).to_contain_text('Du bist am Zug')
  # An uncommitted second step is discarded on reconnect.
  tap(desktop,'d7','d6')
  expect(square(desktop,'d6')).to_have_attribute('data-piece','p')
  desktop.reload()
  desktop.locator('#novaOnlineResume').click()
  expect(square(desktop,'d7')).to_have_attribute('data-piece','p')
  expect(square(desktop,'d5')).to_have_attribute('data-piece','*')
  tap(desktop,'d7','d6')
  expect(square(desktop,'d5')).not_to_have_class(re.compile(r'\bduck-target\b'))
  expect(square(desktop,'e3')).to_have_class(re.compile(r'\bduck-target\b'))
  square(desktop,'e3').click()
  expect(square(phone,'e3')).to_have_attribute('data-piece','*')
  expect(square(phone,'d6')).to_have_attribute('data-piece','p')
  # Second placement starts with another duck already on the board:
  # confirmation must not jump the marker back to e3.
  expect(phone.locator('#novaOnlineStatus')).to_contain_text('Du bist am Zug')
  tap(phone,'g1','f3')
  phone.evaluate("window.__holdDuckSend = true")
  square(phone,'h4').tap()
  expect(square(phone,'h4')).to_have_attribute('data-piece','*',timeout=2000)
  expect(square(phone,'e3')).to_have_attribute('data-piece','.',timeout=2000)
  expect(square(desktop,'e3')).to_have_attribute('data-piece','*')
  # A rejected frame must remove the preview and restore the old duck.
  assert phone.evaluate("window.__releaseDuckSend('e3')")
  expect(square(phone,'e3')).to_have_attribute('data-piece','*',timeout=6500)
  expect(square(phone,'h4')).to_have_attribute('data-piece','.')
  expect(square(phone,'g1')).to_have_attribute('data-piece','N')
  phone.evaluate("window.__holdDuckSend = false")
  tap(phone,'g1','f3')
  square(phone,'h4').tap()
  expect(square(desktop,'h4')).to_have_attribute('data-piece','*')
  assert not errors,errors
  print('PASS: real mobile-shaped and desktop browsers share one Duck room; fullscreen, partial turn, cancellation, placement and reconnect.')
finally:
 static.shutdown()
 if server:
  server.terminate()
  server.wait(timeout=10)
