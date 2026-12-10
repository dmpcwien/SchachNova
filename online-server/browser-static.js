import { readFile } from 'node:fs/promises';

const own = new URL('./web/', import.meta.url);
const shared = new URL('../app/src/main/assets/', import.meta.url);
const botAssets = new Map([
  ['/play/bot', [own, 'bot.html', 'text/html; charset=utf-8']],
  ['/play/bot/', [own, 'bot.html', 'text/html; charset=utf-8']],
  ['/play/bot-shell.js', [own, 'bot-shell.js', 'text/javascript; charset=utf-8']],
  ...['variant-catalog', 'fairy-rules', 'variant-bot', 'advanced-variants', 'duck-rules', 'duck-bot', 'duck-game', 'bughouse-rules', 'bughouse-bot', 'bughouse-ui'].map(name =>
    ['/play/assets/' + name + '.js', [shared, name + '.js', 'text/javascript; charset=utf-8']]),
  ['/play/assets/advanced-variants.css', [shared, 'advanced-variants.css', 'text/css; charset=utf-8']],
  ['/play/assets/duck-game.css', [shared, 'duck-game.css', 'text/css; charset=utf-8']],
  ['/play/assets/bughouse-ui.css', [shared, 'bughouse-ui.css', 'text/css; charset=utf-8']],
  ...[['ffish-browser.js', 'text/javascript; charset=utf-8'], ['ffish.wasm', 'application/wasm'],
      ['SOURCE.txt', 'text/plain; charset=utf-8'], ['COPYING', 'text/plain; charset=utf-8']].map(([file, type]) =>
    ['/play/assets/advanced-variants-engine/' + file, [shared, 'advanced-variants-engine/' + file, type]]),
]);
const assets = new Map([
  ...['move-animator','piece-appearance'].map(name=>['/play/'+name+'.js',[shared,name+'.js','text/javascript; charset=utf-8']]),
  ['/play/variant-piece-style.css',[shared,'variant-piece-style.css','text/css; charset=utf-8']],
  ['/play/pieces/duck.svg',[shared,'pieces/duck.svg','image/svg+xml']],
  ['/play/online-rules-card.js', [shared, 'online-rules-card.js', 'text/javascript; charset=utf-8']],
  ['/play/online-rules-card.css', [shared, 'online-rules-card.css', 'text/css; charset=utf-8']],
  ['/play/tandem', [own, 'tandem.html', 'text/html; charset=utf-8']],
  ['/play/tandem/', [own, 'tandem.html', 'text/html; charset=utf-8']],
  ['/play/tandem-online.js', [shared, 'tandem-online.js', 'text/javascript; charset=utf-8']],
  ['/play/tandem-online.css', [shared, 'tandem-online.css', 'text/css; charset=utf-8']],
  ['/play', [own, 'index.html', 'text/html; charset=utf-8']],
  ['/play/', [own, 'index.html', 'text/html; charset=utf-8']],
  ['/play/browser.css', [own, 'browser.css', 'text/css; charset=utf-8']],
  ['/play/browser.js', [own, 'browser.js', 'text/javascript; charset=utf-8']],
  ['/play/online-board-format.js', [shared, 'online-board-format.js', 'text/javascript; charset=utf-8']],
  ['/play/duck-rules.js', [shared, 'duck-rules.js', 'text/javascript; charset=utf-8']],
  ['/play/online-duck-format.js', [shared, 'online-duck-format.js', 'text/javascript; charset=utf-8']],
  ['/play/online-client.js', [shared, 'online-client.js', 'text/javascript; charset=utf-8']],
  ['/play/online-game.js', [shared, 'online-game.js', 'text/javascript; charset=utf-8']],
  ['/play/online-game.css', [shared, 'online-game.css', 'text/css; charset=utf-8']],
]);
for (const color of ['w', 'b']) for (const piece of 'PNBRQKAC') {
  const file = 'pieces/' + color + piece + '.svg';
  assets.set('/play/' + file, [shared, file, 'image/svg+xml']);
}
for(const skin of ['warmwood','mochi','mellow']) for(const color of ['w','b']) for(const piece of 'PNBRQK'){
  const ext=skin==='warmwood'?'svg':'webp', file='neo-assets/'+skin+'/pieces/'+color+piece+'.'+ext;
  assets.set('/play/'+file,[shared,file,ext==='svg'?'image/svg+xml':'image/webp']);
}
const policy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:",
  "connect-src 'self' wss://schachnova-play-wien.onrender.com",
  "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');
const botPolicy = policy.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'")
  .replace("connect-src 'self' wss://schachnova-play-wien.onrender.com", "connect-src 'self'");
const cache = new Map();

/** Serve only known public files, independent of the working directory. */
export function serveBrowserAsset(req, res) {
  const key = req.url?.split('?', 1)[0];
  const bot = botAssets.has(key);
  const entry = botAssets.get(key) || assets.get(key);
  if (!entry || !['GET', 'HEAD'].includes(req.method)) return false;
  const [base, file, type] = entry;
  const url = new URL(file, base).href;
  if (!cache.has(url)) {
    cache.set(url, readFile(new URL(url)).catch(error => {
      cache.delete(url);
      throw error;
    }));
  }
  cache.get(url).then(data => {
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': bot ? botPolicy : policy,
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    }).end(req.method === 'HEAD' ? undefined : data);
  }, () => {
    res.writeHead(503, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Retry-After': '10',
    }).end(req.method === 'HEAD' ? undefined : 'SchachNova wird gerade aktualisiert.');
  });
  return true;
}
