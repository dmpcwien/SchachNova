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
