"""Bot entry points at Android 360px and PC /play/bot using the real ffish WASM."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright,expect

ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT/"app/src/main/assets"
parser=argparse.ArgumentParser()
parser.add_argument("--pc-url",help="Optional actual /play/bot deployment to test, otherwise use exact mount contract on a fixture")
args=parser.parse_args()
PC=b'''<!doctype html><html data-schachnova-bot="true" data-schachnova-ffish-root="/advanced-variants-engine/"><meta charset="utf-8"><link rel="stylesheet" href="/advanced-variants.css"><main id="homeScreen"><label for="variantSelect">Variante</label><select id="variantSelect"></select><button id="launchGame">Gegen Bot spielen</button><p id="homeNotice" role="status"></p></main><script defer src="/variant-catalog.js"></script><script defer src="/fairy-rules.js"></script><script defer src="/variant-bot.js"></script><script defer src="/advanced-variants.js"></script></html>'''
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*args): pass
 def do_GET(self):
  if self.path!="/play/bot":return super().do_GET()
  self.send_response(200)
  self.send_header("Content-Type","text/html; charset=utf-8")
  self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'")
  self.end_headers();self.wfile.write(PC)
srv=ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=ASSETS))
threading.Thread(target=srv.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
  proxy=os.environ.get("CHESS_TEST_PROXY")
  settings={"proxy":{"server":proxy,"bypass":"127.0.0.1,localhost"}} if proxy else {}
  browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH","/usr/bin/chromium"),args=["--no-sandbox","--disable-dev-shm-usage"],**settings)
  mobile=browser.new_page(viewport={"width":360,"height":740},is_mobile=True,has_touch=True)
  pc=browser.new_page(viewport={"width":1280,"height":850},ignore_https_errors=bool(proxy))
  pc.set_default_timeout(12000);mobile.set_default_timeout(12000)
  origin=f"http://127.0.0.1:{srv.server_port}"
  mobile.goto(origin+"/index.html",wait_until="domcontentloaded")
  pc.goto(args.pc_url or origin+"/play/bot",wait_until="domcontentloaded",timeout=60000)
  if args.pc_url:
   expect(pc.locator("#homeNotice")).to_have_text("Wähle eine Variante, um gegen den Bot zu spielen.")
   expect(pc.locator("#launchGame")).to_be_disabled()
  def launch(page,variant,mobile):
   if mobile:
    page.locator('#novaPlaySection [data-mode="variants"]').evaluate("(el)=>el.click()")
    page.locator("#variantSelect").select_option(variant)
    page.locator("#variantOpponent").select_option("bot")
    expect(page.locator("#variantOpponent")).to_have_value("bot")
    page.locator("#launchGame").evaluate("(el)=>el.click()")
   else:
    page.locator("#variantSelect").select_option(variant)
    page.locator("#launchGame").click()
   expect(page.locator("#novaAdvancedVariantScreen")).to_be_visible(timeout=12000)
   expect(page.locator("#nvStatus")).to_contain_text("Du bist am Zug (Weiß).")
  def saved(page,variant):
   return page.evaluate("(key)=>JSON.parse(localStorage.getItem('schachnova-adv-game-v1:'+key+':bot')||'null')",variant)
  def initial_action(page,variant):
   return page.evaluate("""async(key)=>{
    const ffish=await SchachNovaAdvancedVariants.loadEngine();
    const registry=SchachNovaFairyRules;
    const game=registry.create(ffish,key);
    try{return registry.moveInfo(game.legalMoves()[0],key);}finally{game.dispose();}
   }""",variant)
  def play(page,action):
   frm,to=action["from"],action["to"]
   source=(f'#nvPockets [data-pocket="w{frm}"]' if frm.endswith("@") else f'#nvBoard [data-square="{frm}"]')
   page.locator(source).click()
   page.locator(f'#nvBoard [data-square="{to}"]').click()
   if page.locator("#nvChoice").is_visible():page.locator("#nvChoice button").first.click()
  def back(page):
   assert page.evaluate("SchachNovaAdvancedVariants.goBack()")
  counts={}
  ids=mobile.evaluate("""()=>[...Object.keys(SchachNovaAdvancedVariants.hybrid),...Object.keys(SchachNovaAdvancedVariants.variants)].filter(id=>id!=="standard")""")
  for v in ids:
   launch(mobile,v,True)
   if v=="chess960":
    # The game's randomized position may differ from deterministic registry #518.
    action=initial_action(mobile,v)
    action={"from":"a2","to":"a3"}
   else:action=initial_action(mobile,v)
   play(mobile,action)
   mobile.wait_for_function("(key)=>JSON.parse(localStorage.getItem('schachnova-adv-game-v1:'+key+':bot')||'{}').moves?.length===2",arg=v)
   expect(mobile.locator("#nvStatus")).to_contain_text("Du bist am Zug (Weiß).")
   assert mobile.locator("#nvBoard").bounding_box()["width"]<=360
   counts[v]=mobile.locator("#nvBoard button").count()
   if v=="horde":
    mobile.locator("#nvUndo").click()
    assert saved(mobile,v)["moves"]==[]
   back(mobile)
  # Cancel while the bot's Timer is still queued; resume finishes exactly one reply.
  launch(mobile,"horde",True)
  mobile.evaluate("""()=>{
    document.querySelector('#nvBoard [data-square="a4"]').click();
    document.querySelector('#nvBoard [data-square="a5"]').click();
    SchachNovaAdvancedVariants.goBack();
  }""")
  mobile.wait_for_timeout(160)
  assert len(saved(mobile,"horde")["moves"])==1
  mobile.reload()
  mobile.locator('#novaPlaySection [data-mode="variants"]').evaluate("(el)=>el.click()")
  mobile.locator("#variantSelect").select_option("horde")
  mobile.locator("#variantOpponent").select_option("bot")
  mobile.locator("#launchGame").evaluate("(el)=>el.click()")
  mobile.wait_for_function("()=>JSON.parse(localStorage.getItem('schachnova-adv-game-v1:horde:bot')).moves.length===2")
  for variant in ["euroshogi","janus","grand","capahouse","extinction"]:
   launch(pc,variant,False)
   play(pc,initial_action(pc,variant))
   pc.wait_for_function("(key)=>JSON.parse(localStorage.getItem('schachnova-adv-game-v1:'+key+':bot')||'{}').moves?.length===2",arg=variant)
   expect(pc.locator("#nvStatus")).to_contain_text("Du bist am Zug (Weiß).")
   if variant in ("janus","grand","capahouse"):
    expect(pc.locator("#nvBoard button")).to_have_count(100 if variant=="grand" else 80)
   back(pc)
  assert counts["grand"]==100 and counts["xiangqi"]==90 and counts["shogi"]==81
  tested_pc="actual /play/bot" if args.pc_url else "/play/bot mount fixture with strict CSP"
  print(f"PASS: Android 360px lobby, {len(ids)} variant bot replies, 100/90/81-cell boards, cancellation + resume; PC Euro-Shogi, Janus, Grand and Capahouse bots via {tested_pc}.")
finally:
 srv.shutdown()
