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

  phone = open_app()
  phone.locator('#onlineVariant').select_option('crazyhouse')
  phone.locator('#novaOnlineColor').select_option('white')
  phone.locator('#novaOnlineCreate').click()
  expect(phone.locator('#novaOnlineStatus')).to_contain_text('Warte auf deinen Mitspieler')
  code = phone.locator('#novaOnlineCode').input_value()
  invite = phone.locator('#onlineLink').input_value()
  assert invite == 'https://schachnova-play-wien.onrender.com/play#' + code
  desktop_ctx = b.new_context(ignore_https_errors=bool(os.environ.get("CHESS_TEST_PROXY")),viewport={"width":1280,"height":820})
  desktop = desktop_ctx.new_page()
  desktop.set_default_timeout(12000)
  errors = []
  desktop.on('pageerror', lambda error: errors.append(str(error)))
  desktop.on('console', lambda message: errors.append(message.text) if "violates the following Content Security Policy" in message.text else None)
  base = remote or f'http://127.0.0.1:{port}'
  desktop.goto(base + '/play#' + code)
  expect(desktop.locator('#novaOnlineJoinCode')).to_have_value(code)
  desktop.locator('#novaOnlineJoin').click()
  expect(desktop.locator('#novaOnlineSide')).to_contain_text('Crazyhouse')
  expect(desktop.locator('#novaOnlineBoard > .sq')).to_have_count(64)
  expect(phone.locator('#novaOnlineSide')).to_contain_text('Crazyhouse')
  assert desktop.evaluate('document.documentElement.scrollWidth <= innerWidth+1')

  def square(p, coord):
   return p.locator(f'#novaOnlineBoard [data-square="{coord}"]')
  def play(p, start, end):
   square(p,start).click()
   square(p,end).click()
  play(phone,'e2','e4')
  expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
  play(desktop,'d7','d5')
  expect(square(phone,'d5')).to_have_attribute('data-piece','p')
  play(phone,'e4','d5')
  expect(desktop.locator('#onlinePocketsWhite')).to_be_visible()
  play(desktop,'d8','d5')
  expect(square(phone,'d5')).to_have_attribute('data-piece','q')
  phone.get_by_role('button',name='Schachbrett im Vollbild anzeigen').click()
  expect(phone.locator('#novaOnlineHeader')).to_be_hidden()
  token = phone.locator('#onlinePocketsWhite [data-drop-piece="P"]')
  expect(token).to_be_enabled()
  token.click()
  square(phone,'e4').click()
  expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
  assert phone.evaluate('schachNovaGoBack()')
  expect(phone.locator('#novaOnlineHeader')).to_be_visible()
  assert not errors, errors
  desktop.reload()
  desktop.locator('#novaOnlineJoinCode').fill('0000000000')
  desktop.locator('#novaOnlineJoin').click()
  expect(desktop.locator('#novaOnlineStatus')).to_contain_text('Kein Spielraum')
  expect(desktop.locator('#novaOnlineResume')).to_be_visible()
  desktop.locator('#novaOnlineResume').click()
  expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
  desktop.locator('#novaOnlineResign').click()
  desktop.locator('#novaOnlineConfirmResign').click()
  expect(phone.locator('#novaOnlineStatus')).to_contain_text('Du gewinnst')
  print('PASS: invite link app→desktop, Crazyhouse captures and full-screen reserve drop, same game after browser reload.')

  if os.environ.get("CHESS_TEST_EXPANDED"):
   phone.locator('#novaOnlineNew').click()
   expect(phone.locator('#onlineVariant option[value="berolina"]')).to_have_count(1)
   phone.locator('#onlineVariant').select_option('berolina')
   phone.locator('#novaOnlineCreate').click()
   expect(phone.locator('#novaOnlineStatus')).to_contain_text('Warte auf deinen Mitspieler')
   other_code = phone.locator('#novaOnlineCode').input_value()
   assert other_code != code
   # Same-document navigation: the old finished room must yield to the new
   # link without a manual reload, and the new match must not auto-join.
   desktop.goto(base + '/play#' + other_code)
   expect(desktop.locator('#novaOnlineJoinCode')).to_have_value(other_code)
   expect(desktop.locator('#novaOnlineJoin')).to_be_visible()
   desktop.locator('#novaOnlineJoin').click()
   expect(desktop.locator('#novaOnlineSide')).to_contain_text('Berolina')
   play(phone,'c2','e4')
   # This produces a two-square Berolina en passant field (d3e4).
   expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
   desktop.reload()
   desktop.locator('#novaOnlineResume').click()
   expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
   desktop.locator('#novaOnlineResign').click()
   desktop.locator('#novaOnlineConfirmResign').click()
   expect(phone.locator('#novaOnlineStatus')).to_contain_text('Du gewinnst')
   assert not errors, errors
   print('PASS: shared expanded variant catalog, Berolina dual-coordinate en passant FEN, browser resume.')

  if os.environ.get("CHESS_TEST_EXPANDED"):
   for mode,label in [('antichess','Räuberschach'),('fivecheck','Fünf-Schach')]:
    phone.locator('#novaOnlineNew').click()
    expect(phone.locator('#onlineVariant option')).to_have_count(14)
    phone.locator('#onlineVariant').select_option(mode)
    phone.locator('#novaOnlineColor').select_option('white')
    phone.locator('#novaOnlineCreate').click()
    expect(phone.locator('#novaOnlineStatus')).to_contain_text('Warte auf deinen Mitspieler')
    new_code=phone.locator('#novaOnlineCode').input_value()
    desktop.goto(base+'/play#'+new_code,wait_until='domcontentloaded',timeout=45000)
    expect(desktop.locator('#novaOnlineJoinCode')).to_have_value(new_code)
    desktop.locator('#novaOnlineJoin').click()
    expect(desktop.locator('#novaOnlineSide')).to_contain_text(label)
    play(phone,'e2','e4')
    expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
    if mode=='antichess':
     play(desktop,'d7','d5')
     expect(square(phone,'d5')).to_have_attribute('data-piece','p')
     play(phone,'g1','f3')
     expect(square(phone,'g1')).to_have_attribute('data-piece','N')
     expect(square(phone,'f3')).to_have_attribute('data-piece','.')
     play(phone,'e4','d5')
     expect(square(desktop,'d5')).to_have_attribute('data-piece','P')
    else:
     expect(desktop.locator('#novaOnlineSide')).to_contain_text('Weiß 5, Schwarz 5')
     play(desktop,'f7','f6')
     expect(square(phone,'f6')).to_have_attribute('data-piece','p')
     play(phone,'d1','h5')
     expect(desktop.locator('#novaOnlineSide')).to_contain_text('Weiß 4, Schwarz 5')
    desktop.locator('#novaOnlineResign').click()
    desktop.locator('#novaOnlineConfirmResign').click()
    expect(phone.locator('#novaOnlineStatus')).to_contain_text('Du gewinnst')
   assert not errors, errors
   print('PASS: live catalog, Antichess forced capture, Five-Check countdown on both clients.')

finally:
 static.shutdown()
 if server:
  server.terminate()
  server.wait(timeout=10)
