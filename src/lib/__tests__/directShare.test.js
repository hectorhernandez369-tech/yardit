import test from 'node:test';
import assert from 'node:assert/strict';
import { shareWithAutoCopy } from '../directShare.js';

const payload = {
  title: 'YARDIT — Here now!',
  text: 'YARDIT — Here now!\nHours: Tue, Dec 1 · 9:12 AM–1:12 PM PST\nLocation: Porterville',
  url: 'https://yardit.app/functions/shareVendorStop?vendorPin=pin&vendorCheckIn=stop',
};
const error = name => Object.assign(new Error(name), { name });

test('pending automatic copy does not delay the native chooser or lose API receiver bindings', async () => {
  const calls = [];
  let finishCopy;
  const clipboard = {
    writeText(message) {
      assert.equal(this, clipboard);
      calls.push(['copy', message]);
      return new Promise(resolve => { finishCopy = resolve; });
    },
  };
  const browser = {
    clipboard,
    share(data) {
      assert.equal(this, browser);
      calls.push(['share', data]);
      return Promise.resolve();
    },
  };
  const result = shareWithAutoCopy(payload, browser);
  // No microtask or clipboard completion is needed to open the native chooser.
  assert.deepEqual(calls, [['copy', `${payload.text}\n\n${payload.url}`], ['share', payload]]);
  finishCopy();
  assert.deepEqual(await result, { status: 'shared', copied: true });
});

test('automatic backup preserves the message and avoids appending a URL already present', async () => {
  const existing = `${payload.text}\n\n${payload.url}`;
  let copied;
  const result = await shareWithAutoCopy({ ...payload, text: existing }, {
    clipboard: { writeText(value) { copied = value; } },
  });
  assert.equal(copied, existing);
  assert.equal(copied.split(payload.url).length - 1, 1);
  assert.deepEqual(result, { status: 'copied', copied: true });
});

test('a browser without native sharing automatically copies complete text and link', async () => {
  let copied;
  const result = await shareWithAutoCopy(payload, {
    clipboard: { async writeText(value) { copied = value; } },
  });
  assert.equal(copied, `${payload.text}\n\n${payload.url}`);
  assert.deepEqual(result, { status: 'copied', copied: true });
});

test('synchronous or rejected clipboard failures never block native sharing', async () => {
  for (const writeText of [
    () => { throw error('NotAllowedError'); },
    () => Promise.reject(error('NotAllowedError')),
  ]) {
    let opened = 0;
    const result = await shareWithAutoCopy(payload, {
      clipboard: { writeText },
      share(data) { opened += 1; assert.deepEqual(data, payload); },
    });
    assert.equal(opened, 1);
    assert.deepEqual(result, { status: 'shared', copied: false });
  }
});

test('native cancellation stays cancelled regardless of clipboard outcome', async () => {
  for (const copied of [true, false]) {
    for (const share of [
      () => { throw error('AbortError'); },
      () => Promise.reject(error('AbortError')),
    ]) {
      const result = await shareWithAutoCopy(payload, {
        clipboard: { writeText: () => copied ? Promise.resolve() : Promise.reject(error('NotAllowedError')) },
        share,
      });
      assert.deepEqual(result, { status: 'cancelled', copied });
    }
  }
});

test('failed native sharing returns copied only if its automatic backup succeeded', async () => {
  for (const copied of [true, false]) {
    for (const share of [
      () => { throw error('NotAllowedError'); },
      () => Promise.reject(error('DataError')),
    ]) {
      const result = await shareWithAutoCopy(payload, {
        clipboard: { writeText: () => copied ? Promise.resolve() : Promise.reject(error('NotAllowedError')) },
        share,
      });
      assert.deepEqual(result, { status: copied ? 'copied' : 'unavailable', copied });
    }
  }
});

test('missing browser APIs report unavailable without throwing', async () => {
  for (const browser of [null, {}, { clipboard: {} }, { share: false }]) {
    assert.deepEqual(await shareWithAutoCopy(payload, browser), { status: 'unavailable', copied: false });
  }
});

test('restricted clipboard getters and native getters are handled independently', async () => {
  let opened = false;
  const copyRestricted = {
    get clipboard() { throw error('SecurityError'); },
    share() { opened = true; },
  };
  assert.deepEqual(await shareWithAutoCopy(payload, copyRestricted), { status: 'shared', copied: false });
  assert.equal(opened, true);
  const shareRestricted = {
    clipboard: { writeText() {} },
    get share() { throw error('SecurityError'); },
  };
  assert.deepEqual(await shareWithAutoCopy(payload, shareRestricted), { status: 'copied', copied: true });
});

test('an open native chooser is not prematurely reported as a clipboard-only fallback', async () => {
  let finishShare;
  let settled = false;
  const result = shareWithAutoCopy(payload, {
    clipboard: { writeText() {} },
    share: () => new Promise(resolve => { finishShare = resolve; }),
  }).then(value => { settled = true; return value; });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false);
  finishShare();
  assert.deepEqual(await result, { status: 'shared', copied: true });
});

test('link-only and text-only payloads copy cleanly', async () => {
  for (const [data, expected] of [
    [{ title: payload.title, url: payload.url }, payload.url],
    [{ title: payload.title, text: payload.text }, payload.text],
  ]) {
    let copied;
    await shareWithAutoCopy(data, { clipboard: { writeText(value) { copied = value; } } });
    assert.equal(copied, expected);
  }
});
