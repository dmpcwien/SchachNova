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
  desktop_ctx.add_init_script("""window.variantSlides=[];const old=Element.prototype.animate;
  Element.prototype.animate=function(frames, opts){
   if(this.classList.contains('nova-motion-sprite'))variantSlides.push({src:this.querySelector('img')?.src,easing:opts.easing});
   return old.call(this,frames,opts);
  };""")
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
   # The variant title also appears in the waiting room; wait for the
   # authoritative turn before interacting, not just for a visible board.
   expect(p.locator('#novaOnlineStatus')).to_have_text('Du bist am Zug.')
   square(p,start).click()
   square(p,end).click()
  play(phone,'e2','e4')
  expect(square(desktop,'e4')).to_have_attribute('data-piece','P')
  desktop.wait_for_function("variantSlides.some(x=>x.src?.startsWith('data:image/svg')&&x.easing==='cubic-bezier(.25,.74,.26,1)')")
  assert square(desktop,'e4').locator('img').get_attribute('src')==square(phone,'e4').locator('img').get_attribute('src')
  assert phone.evaluate("document.querySelectorAll('.nova-motion-sprite').length===0"),"reduced motion must not leave sprites"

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
    expect(phone.locator('#onlineVariant option')).to_have_count(22)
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

  if os.environ.get("CHESS_TEST_EXPANDED"):
   for mode,label,cols,rows,white_start in [
    ('losalamos','Los-Alamos-Schach',6,6,'a6'),
    ('capablanca','Capablanca-Schach',10,8,'a8'),
   ]:
    phone.locator('#novaOnlineNew').click()
    phone.locator('#onlineVariant').select_option(mode)
    phone.locator('#novaOnlineColor').select_option('white')
    phone.locator('#novaOnlineCreate').click()
    expect(phone.locator('#novaOnlineStatus')).to_contain_text('Warte auf deinen Mitspieler')
    code=phone.locator('#novaOnlineCode').input_value()
    desktop.goto(base+'/play#'+code,wait_until='domcontentloaded',timeout=45000)
    desktop.locator('#novaOnlineJoin').click()
    expect(desktop.locator('#novaOnlineSide')).to_contain_text(label)
    phone.get_by_role('button',name='Schachbrett im Vollbild anzeigen').click()
    expect(phone.locator('#novaOnlineHeader')).to_be_hidden()
    for page,first in [(phone,white_start),(desktop,f'{chr(96+cols)}1')]:
     cells=page.locator('#novaOnlineBoard > .sq')
     expect(cells).to_have_count(cols*rows)
     expect(cells.first).to_have_attribute('data-square',first)
     assert page.locator('#novaOnlineBoard').evaluate('(board) => getComputedStyle(board).gridTemplateColumns.split(/ +/).length')==cols
     box=cells.first.bounding_box()
     assert abs(box['width']-box['height']) < 2, box
     assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1')
    if mode=='losalamos':
     play(phone,'f2','f4')
     expect(square(phone,'f2')).to_have_attribute('data-piece','P')
     play(phone,'f2','f3')
     expect(square(desktop,'f3')).to_have_attribute('data-piece','P')
     play(desktop,'a5','a4')
     expect(square(phone,'a4')).to_have_attribute('data-piece','p')
     retained='f3'
    else:
     for field,kind in [('c1','A'),('h1','C')]:
      expect(square(phone,field)).to_have_attribute('data-piece',kind)
      phone.wait_for_function("(field) => {const img=document.querySelector('#novaOnlineBoard [data-square='+field+'] img');return img && img.complete && img.naturalWidth>0}",arg=field)
      expect(square(desktop,field)).to_have_attribute('data-piece',kind)
      desktop.wait_for_function("(field) => {const img=document.querySelector('#novaOnlineBoard [data-square='+field+'] img');return img && img.complete && img.naturalWidth>0}",arg=field)
     for wf,wt,bf,bt in [('h2','h3','a7','a6'),('g1','h2','b7','b6'),('h1','i3','c7','c6'),('i1','j3','d7','d6')]:
      play(phone,wf,wt)
      expect(square(desktop,wt)).not_to_have_attribute('data-piece','.')
      play(desktop,bf,bt)
      expect(square(phone,bt)).to_have_attribute('data-piece','p')
     play(phone,'f1','i1')
     expect(square(desktop,'i1')).to_have_attribute('data-piece','K')
     expect(square(desktop,'h1')).to_have_attribute('data-piece','R')
     retained='i1'
    assert phone.evaluate('schachNovaGoBack()')
    desktop.reload(wait_until='domcontentloaded',timeout=45000)
    desktop.locator('#novaOnlineResume').click()
    expect(square(desktop,retained)).not_to_have_attribute('data-piece','.')
    square(desktop,f'{chr(96+cols)}1').focus()
    desktop.keyboard.press('ArrowDown')
    expect(square(desktop,f'{chr(96+cols)}2')).to_be_focused()
    desktop.locator('#novaOnlineResign').click()
    desktop.locator('#novaOnlineConfirmResign').click()
    expect(phone.locator('#novaOnlineStatus')).to_contain_text('Du gewinnst')
   assert not errors, errors
   print('PASS: 6×6 and 10×8 Android layout vs PC, piece art, legal moves/castling, orientation, full-screen, and resume.')

  if os.environ.get("CHESS_TEST_EXPANDED"):
   for mode,label,line,dest,kind,available in [
    ('losalamos','Los-Alamos-Schach','a2a3 b5b4 a3b4 f5f4 b4b5 f4f3 b5a6','a6','N','nqr'),
    ('capablanca','Capablanca-Schach','a2a4 b7b5 a4b5 j7j6 b5b6 j6j5 b6b7 j5j4 b7a8','a8','A','abcnqr'),
   ]:
    phone.locator('#novaOnlineNew').click()
    phone.locator('#onlineVariant').select_option(mode)
    phone.locator('#novaOnlineCreate').click()
    expect(phone.locator('#novaOnlineStatus')).to_contain_text('Warte auf deinen Mitspieler')
    code=phone.locator('#novaOnlineCode').input_value()
    desktop.goto(base+'/play#'+code,wait_until='domcontentloaded',timeout=45000)
    desktop.locator('#novaOnlineJoin').click()
    expect(phone.locator('#novaOnlineSide')).to_contain_text(label)
    moves=re.findall(r'([a-j][1-8])([a-j][1-8])',line)
    for i,(start,end) in enumerate(moves[:-1]):
     mover,other=(phone,desktop) if i%2==0 else (desktop,phone)
     play(mover,start,end)
     expect(square(other,end)).to_have_attribute('data-piece','P' if i%2==0 else 'p')
    play(phone,*moves[-1])
    expect(phone.locator('#novaOnlinePromotion')).to_be_visible()
    shown=phone.locator('#novaOnlinePromotion [data-online-piece]:visible').evaluate_all('(buttons)=>buttons.map(b=>b.dataset.onlinePiece).sort().join("")')
    assert shown==available,shown
    phone.locator(f'#novaOnlinePromotion [data-online-piece="{kind.lower()}"]').click()
    expect(square(desktop,dest)).to_have_attribute('data-piece',kind)
    expect(square(phone,dest)).to_have_attribute('data-piece',kind)
    desktop.locator('#novaOnlineResign').click()
    desktop.locator('#novaOnlineConfirmResign').click()
    expect(phone.locator('#novaOnlineStatus')).to_contain_text('Du gewinnst')
   assert not errors, errors
   print('PASS: variant-specific promotions from the actual starting positions, synchronized on both clients.')

finally:
 static.shutdown()
 if server:
  server.terminate()
  server.wait(timeout=10)
