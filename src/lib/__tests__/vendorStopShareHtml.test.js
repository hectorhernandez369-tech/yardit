import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Buffer } from 'node:buffer';
import { build } from 'esbuild';
import { buildVendorStopShare } from '../vendorStopShare.js';

const require = createRequire(import.meta.url);
const compiled = await build({
  entryPoints: ['base44/functions/shareVendorStop/entry.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{ name: 'public-share-fixtures', setup(builder) {
    builder.onResolve({ filter: /^npm:@base44\/sdk@/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const createClientFromRequest = req => { req.sdkCalls++; return req.client; };' }));
    builder.onResolve({ filter: /^npm:tz-lookup@/ }, () => ({ path: require.resolve('tz-lookup') }));
  } }],
});
const { default: handler } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

const PIN = '69fbf562a9518a824db7ea98', ACCOUNT = '69fbdbf16a81578f4226578c', STOP = '6b0f0009c9cf8ca1cf7d2aeb';
const NEXT_STOP = '6b0f0009c9cf8ca1cf7d2aec';
const NOW = Date.parse('2026-12-01T19:00:00.000Z');

function fixture() {
  return {
    VendorPin: [{ id: PIN, vendor_account_id: ACCOUNT, pin_name: 'Truck 1', is_active: true,
      pin_logo_url: 'https://example.test/vendor-logo.png' }],
    VendorAccount: [{ id: ACCOUNT, business_name: 'Legal Company', vendor_display_name: 'YARDIT', is_active: true,
      business_logo: 'https://example.test/business-logo.png', owner_email: 'private-owner@example.test',
      business_address: 'Private office address', business_phone: 'PRIVATE-PHONE' }],
    VendorPinCheckIn: [{ id: STOP, vendor_pin_id: PIN, vendor_account_id: ACCOUNT, status: 'live',
      checkin_latitude: 36.06581, checkin_longitude: -119.0113603,
      checkin_display_address: '300 East Olive Avenue, Porterville, California',
      checkin_start_time: '2026-12-01T17:12:00.000Z', checkin_end_time: '2026-12-01T21:12:00.000Z',
      created_date: '2026-12-01T17:12:00.000Z', checked_in_by_email: 'private-checker@example.test' }],
  };
}

function matches(row, query) {
  return Object.entries(query).every(([key, rule]) => {
    if (typeof rule !== 'object' || rule === null) return row[key] === rule;
    return Object.entries(rule).every(([operator, target]) => {
      if (operator === '$lte') return row[key] <= target;
      if (operator === '$gt') return row[key] > target;
      throw new Error('Unexpected query operator ' + operator);
    });
  });
}

async function call(rows = fixture(), { params = { vendorPin: PIN, vendorCheckIn: STOP }, appUrl = 'https://yardit.app', method = 'GET', fail = false } = {}) {
  const calls = [];
  const req = new Request('https://internal-worker.example/functions/shareVendorStop?' + new URLSearchParams(params), {
    method, headers: appUrl === null ? {} : { 'X-Base44-App-Url': appUrl },
  });
  req.sdkCalls = 0;
  req.client = { auth: { me() { throw new Error('A public share must not require a login'); } }, asServiceRole: { entities:
    Object.fromEntries(Object.entries(rows).map(([entityName, records]) => [entityName, { async filter(query, sort, limit) {
      calls.push({ entityName, query, limit });
      if (fail) throw new Error('PRIVATE-SERVER-ERROR: credentials@example.test');
      assert.equal(limit, 1, 'Every read is bounded to one matching record');
      const field = sort.replace(/^-/, '');
      return records.filter((row) => matches(row, query))
        .sort((a, b) => String(b[field] || '').localeCompare(String(a[field] || ''))).slice(0, limit);
    } }])) } };
  const response = await handler(req);
  return { response, html: await response.text(), calls, sdkCalls: req.sdkCalls };
}

const encodedParams = (stop = STOP) => `vendorPin=${PIN}&amp;vendorCheckIn=${stop}`;
function assertStopped(result, status = 410) {
  assert.equal(result.response.status, status);
  assert.doesNotMatch(result.html, /Here now|300 East Olive|private-owner|Private office|PRIVATE-PHONE|private-checker|vendor-logo/);
  assert.match(result.html, /Find current locations on Yardit/);
}

test('anonymous GET serves current-stop metadata and a human map link without redirects or private fields', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const result = await call();
  assert.equal(result.response.status, 200);
  assert.equal(result.response.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(result.response.headers.get('cache-control'), 'no-store, max-age=0');
  assert.equal(result.response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(result.calls.length, 4);
  assert.match(result.html, /<title>YARDIT — Here now!<\/title>/);
  assert.match(result.html, /Tue, Dec 1, 2026 · 9:12 AM–1:12 PM PST/);
  assert.match(result.html, /300 East Olive Avenue, Porterville, California/);
  assert.ok(result.html.includes(`property="og:url" content="https://yardit.app/functions/shareVendorStop?${encodedParams()}"`));
  assert.ok(result.html.includes(`href="https://yardit.app/?${encodedParams()}"`));
  assert.match(result.html, /Open this stop on Yardit/);
  assert.doesNotMatch(result.html, /<script|http-equiv|private-owner|Private office|PRIVATE-PHONE|private-checker|Legal Company/);
  assert.equal(result.response.headers.get('location'), null);
});

test('crawler metadata and visible text escape every public field', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const data = fixture();
  data.VendorAccount[0].vendor_display_name = 'Acme "X" & <script>alert(1)</script>';
  data.VendorPin[0].pin_name = "Truck <b>'one'</b>";
  data.VendorPinCheckIn[0].checkin_display_address = '1 "Main" & <svg onload="evil()">';
  data.VendorPin[0].pin_logo_url = 'https://example.test/logo.png?a=one&b=two';
  const { html, response } = await call(data);
  assert.equal(response.status, 200);
  assert.match(html, /Acme &quot;X&quot; &amp; &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Truck &lt;b&gt;&#39;one&#39;&lt;\/b&gt;/);
  assert.match(html, /1 &quot;Main&quot; &amp; &lt;svg onload=&quot;evil\(\)&quot;&gt;/);
  assert.match(html, /logo\.png\?a=one&amp;b=two/);
  assert.doesNotMatch(html, /<script|<svg|<b>|onload="evil/);
});

test('logo URLs permit only absolute HTTP(S) with no embedded credentials and use safe fallback', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  for (const unsafe of ['javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>', 'file:///private', '//other.test/logo', 'https://secret:password@example.test/logo']) {
    const data = fixture();
    data.VendorPin[0].pin_logo_url = unsafe;
    let result = await call(data);
    assert.match(result.html, /https:\/\/example\.test\/business-logo\.png/);
    assert.ok(!result.html.includes(unsafe));
    data.VendorAccount[0].business_logo = unsafe;
    result = await call(data);
    assert.doesNotMatch(result.html, /property="og:image"|class="logo"|javascript:|password@/);
  }
});

test('paused, ended, expired, scheduled, future, invalid and missing stops never expose live details', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  for (const changes of [
    { status: 'paused' }, { status: 'ended' }, { status: 'expired' }, { status: 'scheduled_live' },
    { checkin_end_time: new Date(NOW).toISOString() }, { checkin_start_time: '2026-12-02T17:12:00.000Z' },
    { checkin_start_time: 'bad-date' }, { checkin_end_time: 'bad-date' }, { checkin_latitude: 91 }, { checkin_longitude: NaN },
    { checkin_start_time: '2026-12-01T17:12:00' }, { checkin_end_time: '2026-12-01T21:12:00' },
  ]) {
    const data = fixture();
    Object.assign(data.VendorPinCheckIn[0], changes);
    assertStopped(await call(data));
  }
  const missing = fixture();
  missing.VendorPinCheckIn = [];
  assertStopped(await call(missing));
});

test('inactive or mismatched vendor/pin records and wrong requested pin are unavailable', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  for (const entity of ['VendorPin', 'VendorAccount']) {
    const data = fixture();
    data[entity][0].is_active = false;
    assertStopped(await call(data));
  }
  const mismatch = fixture();
  mismatch.VendorPin[0].vendor_account_id = '000000000000000000000001';
  assertStopped(await call(mismatch));
  assertStopped(await call(fixture(), { params: { vendorPin: '000000000000000000000001', vendorCheckIn: STOP } }));
});

test('a replaced stop cannot reuse the new location or claim Here now', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const data = fixture();
  data.VendorPinCheckIn.push({ ...data.VendorPinCheckIn[0], id: NEXT_STOP,
    created_date: '2026-12-01T18:30:00.000Z', checkin_start_time: '2026-12-01T18:30:00.000Z',
    checkin_display_address: 'Different new stop address' });
  const older = await call(data);
  assertStopped(older);
  assert.doesNotMatch(older.html, /Different new stop/);
  const latest = await call(data, { params: { vendorPin: PIN, vendorCheckIn: NEXT_STOP } });
  assert.equal(latest.response.status, 200);
  assert.match(latest.html, /Different new stop address/);
  assert.ok(latest.html.includes(`href="https://yardit.app/?${encodedParams(NEXT_STOP)}"`));
});

test('malformed, missing, and duplicate IDs are rejected before SDK or database access', async () => {
  for (const params of [
    {}, { vendorPin: PIN }, { vendorCheckIn: STOP }, { vendorPin: '', vendorCheckIn: STOP },
    { vendorPin: PIN, vendorCheckIn: 'not-an-id' }, { vendorPin: '<script>', vendorCheckIn: STOP },
    `vendorPin=${PIN}&vendorPin=${PIN}&vendorCheckIn=${STOP}`,
  ]) {
    const result = await call(fixture(), { params });
    assert.equal(result.response.status, 400);
    assert.equal(result.sdkCalls, 0);
    assert.equal(result.calls.length, 0);
    assert.doesNotMatch(result.html, /Here now|<script/);
  }
  const post = await call(fixture(), { method: 'POST' });
  assert.equal(post.response.status, 405);
  assert.equal(post.response.headers.get('allow'), 'GET, HEAD');
  assert.equal(post.sdkCalls, 0);
});

test('backend failure returns neutral 503 without cached details or error leakage', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  const result = await call(fixture(), { fail: true });
  assertStopped(result, 503);
  assert.equal(result.response.headers.get('retry-after'), '30');
  assert.doesNotMatch(result.html, /PRIVATE-SERVER-ERROR|credentials@example|Error:|stack/);
});

test('hours match frontend payload in stop-local time, including overnight and DST changes', async (t) => {
  let now = NOW;
  t.mock.method(Date, 'now', () => now);
  const cases = [
    { changes: {}, expected: 'Tue, Dec 1, 2026 · 9:12 AM–1:12 PM PST', now: NOW },
    { changes: { checkin_latitude: 40.7128, checkin_longitude: -74.006 }, expected: 'Tue, Dec 1, 2026 · 12:12 PM–4:12 PM EST', now: NOW },
    { changes: { checkin_start_time: '2026-12-02T06:00:00Z', checkin_end_time: '2026-12-02T10:00:00Z' },
      expected: 'Tue, Dec 1, 2026 · 10:00 PM – Wed, Dec 2, 2026 · 2:00 AM PST', now: Date.parse('2026-12-02T07:00:00Z') },
    { changes: { checkin_start_time: '2026-11-01T08:30:00Z', checkin_end_time: '2026-11-01T09:30:00Z' },
      expected: 'Sun, Nov 1, 2026 · 1:30 AM PDT–1:30 AM PST', now: Date.parse('2026-11-01T09:00:00Z') },
  ];
  for (const item of cases) {
    now = item.now;
    const data = fixture();
    Object.assign(data.VendorPinCheckIn[0], item.changes);
    const result = await call(data);
    assert.equal(result.response.status, 200);
    const share = buildVendorStopShare({ pin: data.VendorPin[0], account: data.VendorAccount[0], checkIn: data.VendorPinCheckIn[0],
      origin: 'https://yardit.app', now: new Date(now) });
    assert.equal(share.hours, item.expected);
    assert.ok(result.html.includes(share.hours));
    assert.ok(result.html.includes(share.url.replaceAll('&', '&amp;')));
  }
});

test('origin comes from server app header or Yardit fallback, never request host or query destination', async (t) => {
  t.mock.method(Date, 'now', () => NOW);
  for (const appUrl of [null, 'not-a-url', 'javascript:alert(1)', 'https://username:secret@example.test',
    'https://evil.example', 'http://yardit.app', 'https://yardit.app:444', 'https://yardit.app.evil.example']) {
    const { html, response } = await call(fixture(), { appUrl,
      params: { vendorPin: PIN, vendorCheckIn: STOP, destination: 'https://evil.example', origin: 'https://evil.example' } });
    assert.equal(response.status, 200);
    assert.match(html, /https:\/\/yardit\.app\/functions\/shareVendorStop/);
    assert.doesNotMatch(html, /internal-worker|evil\.example|username:secret/);
  }
  const checkpoint = 'checkpoint--690f554506edf795e5d84121--6b0e74ac75f9cbb1abf00d01.base44.app';
  const { html } = await call(fixture(), { appUrl: `https://${checkpoint}/editor?irrelevant=1` });
  assert.ok(html.includes(`https://${checkpoint}/functions/shareVendorStop`));
  assert.doesNotMatch(html, /editor\?|irrelevant/);
});

test('expired during lookup is rechecked before rendering and HEAD returns no body', async (t) => {
  let reads = 0;
  const data = fixture();
  const end = Date.parse(data.VendorPinCheckIn[0].checkin_end_time);
  t.mock.method(Date, 'now', () => ++reads === 1 ? NOW : end);
  assertStopped(await call(data));
  const head = await call(data, { method: 'HEAD' });
  assert.equal(head.response.status, 410);
  assert.equal(head.html, '');
  assert.equal(head.response.headers.get('content-type'), 'text/html; charset=utf-8');
});
