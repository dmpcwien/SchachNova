import { once } from 'node:events';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import test from 'node:test';
import { serveBrowserAsset } from '../browser-static.js';

test('desktop route serves its own and the shared app assets, without wider file access', async t => {
  const instance = createServer((req, res) => {
    if (!serveBrowserAsset(req, res)) res.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  await once(instance, 'listening');
  t.after(() => instance.close());
  const base = 'http://127.0.0.1:' + instance.address().port;
  const page = await fetch(base + '/play?test=1');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.match(await page.text(), /id="onlineVariant"/);
  for (const [file, type] of [
    ['browser.js', /javascript/], ['browser.css', /text\/css/],
    ['online-client.js', /javascript/], ['online-game.js', /javascript/],
    ['online-game.css', /text\/css/], ['pieces/wK.svg', /image\/svg/],
  ]) {
    const res = await fetch(base + '/play/' + file, { method: 'HEAD' });
    assert.equal(res.status, 200, file);
    assert.match(res.headers.get('content-type'), type);
    assert.ok(Number(res.headers.get('content-length')) > 0);
    assert.equal(await res.text(), '');
  }
  assert.equal((await fetch(base + '/play/server.js')).status, 404);
  assert.equal((await fetch(base + '/app/build.gradle.kts')).status, 404);
  assert.equal((await fetch(base + '/play', { method: 'POST' })).status, 404);
});

test('bot page uses an isolated CSP and an exact static allowlist', async t => {
  const instance = createServer((req, res) => {
    if (!serveBrowserAsset(req, res)) res.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  await once(instance, 'listening');
  t.after(() => instance.close());
  const base = 'http://127.0.0.1:' + instance.address().port;
  const page = await fetch(base + '/play/bot');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self' 'wasm-unsafe-eval'/);
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self';/);
  assert.doesNotMatch(page.headers.get('content-security-policy'), /'unsafe-inline'|'unsafe-eval'/);
  const html = await page.text();
  assert.match(html, /data-schachnova-bot="true"/);
  assert.match(html, /id="variantSelect"/);
  assert.doesNotMatch(html, /online-client\.js/);
  assert.equal((await fetch(base + '/play/assets/advanced-variants-engine/ffish.js')).status, 404);
  assert.equal((await fetch(base + '/play/assets/other.js')).status, 404);
  assert.equal((await fetch(base + '/play/bot', { method:'POST' })).status, 404);
});
