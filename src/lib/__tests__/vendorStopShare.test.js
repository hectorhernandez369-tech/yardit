import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVendorStopShare, formatVendorStopHours } from '../vendorStopShare.js';

const fixture = () => ({
  pin: { id: '69fbf562a9518a824db7ea98', vendor_account_id: '69fbdbf16a81578f4226578c', pin_name: 'Truck 1', is_active: true },
  account: { id: '69fbdbf16a81578f4226578c', business_name: 'Yardit Business', vendor_display_name: 'YARDIT', is_active: true, owner_email: 'private@example.test', business_address: 'Private office' },
  checkIn: { id: '6b0f0009c9cf8ca1cf7d2aeb', vendor_pin_id: '69fbf562a9518a824db7ea98', vendor_account_id: '69fbdbf16a81578f4226578c',
    status: 'live', checkin_latitude: 36.06581, checkin_longitude: -119.0113603,
    checkin_display_address: '300 East Olive Avenue, Porterville, California',
    checkin_start_time: '2026-12-01T17:12:00.000Z', checkin_end_time: '2026-12-01T21:12:00.000Z' },
  origin: 'https://yardit.app/VendorPublicPage?accountId=old#details',
  now: new Date('2026-12-01T19:00:00.000Z'),
});

test('shares the current visit, public vendor identity, hours, address, and exact stop URL', () => {
  const share = buildVendorStopShare(fixture());
  assert.equal(share.title, 'YARDIT — Here now!');
  assert.equal(share.hours, 'Tue, Dec 1, 2026 · 9:12 AM–1:12 PM PST');
  assert.equal(share.text, 'YARDIT — Here now!\nTruck 1\nHours: Tue, Dec 1, 2026 · 9:12 AM–1:12 PM PST\nLocation: 300 East Olive Avenue, Porterville, California\nView this stop on Yardit.');
  assert.equal(share.timeZone, 'America/Los_Angeles');
  assert.equal(share.endsAt, '2026-12-01T21:12:00.000Z');
  assert.equal(share.url, 'https://yardit.app/functions/shareVendorStop?vendorPin=69fbf562a9518a824db7ea98&vendorCheckIn=6b0f0009c9cf8ca1cf7d2aeb');
  assert.equal(share.mapUrl, 'https://yardit.app/?vendorPin=69fbf562a9518a824db7ea98&vendorCheckIn=6b0f0009c9cf8ca1cf7d2aeb');
  assert.doesNotMatch(JSON.stringify(share), /Private office|private@example|Yardit Business/);
});

test('hours use the stop timezone rather than the device timezone', () => {
  const originalZone = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Tokyo';
    const california = buildVendorStopShare(fixture());
    assert.equal(california.hours, 'Tue, Dec 1, 2026 · 9:12 AM–1:12 PM PST');
    const newYork = fixture();
    Object.assign(newYork.checkIn, { checkin_latitude: 40.7128, checkin_longitude: -74.006 });
    assert.equal(buildVendorStopShare(newYork).hours, 'Tue, Dec 1, 2026 · 12:12 PM–4:12 PM EST');
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test('overnight stops carry both calendar dates', () => {
  const data = fixture();
  Object.assign(data.checkIn, { checkin_start_time: '2026-12-02T06:00:00Z', checkin_end_time: '2026-12-02T10:00:00Z' });
  data.now = new Date('2026-12-02T07:00:00Z');
  assert.equal(buildVendorStopShare(data).hours, 'Tue, Dec 1, 2026 · 10:00 PM – Wed, Dec 2, 2026 · 2:00 AM PST');
});

test('DST changes label both clock zones instead of hiding the repeated hour', () => {
  const data = fixture();
  Object.assign(data.checkIn, { checkin_start_time: '2026-11-01T08:30:00Z', checkin_end_time: '2026-11-01T09:30:00Z' });
  data.now = new Date('2026-11-01T09:00:00Z');
  assert.equal(buildVendorStopShare(data).hours, 'Sun, Nov 1, 2026 · 1:30 AM PDT–1:30 AM PST');
});

test('Here now starts exactly at check-in and ends exactly at checkout', () => {
  const data = fixture();
  data.now = new Date(data.checkIn.checkin_start_time);
  assert.ok(buildVendorStopShare(data));
  data.now = new Date(Date.parse(data.checkIn.checkin_start_time) - 1);
  assert.equal(buildVendorStopShare(data), null);
  data.now = new Date(data.checkIn.checkin_end_time);
  assert.equal(buildVendorStopShare(data), null);
  data.now = new Date(Date.parse(data.checkIn.checkin_end_time) + 1);
  assert.equal(buildVendorStopShare(data), null);
});

test('paused, ended, expired, scheduled, and inactive locations cannot say Here now', () => {
  for (const status of ['paused', 'ended', 'expired', 'scheduled_live', 'scheduled', undefined]) {
    const data = fixture();
    data.checkIn.status = status;
    assert.equal(buildVendorStopShare(data), null, `status=${status}`);
  }
  for (const target of ['pin', 'account']) {
    const data = fixture();
    data[target].is_active = false;
    assert.equal(buildVendorStopShare(data), null, `${target} inactive`);
  }
});

test('missing identities and mismatched pin/account relationships cannot produce a share', () => {
  for (const target of ['pin', 'account', 'checkIn']) {
    const data = fixture();
    delete data[target].id;
    assert.equal(buildVendorStopShare(data), null, `missing ${target} identity`);
  }
  for (const [target, field] of [['pin', 'vendor_account_id'], ['checkIn', 'vendor_account_id'], ['checkIn', 'vendor_pin_id']]) {
    const data = fixture();
    data[target][field] = 'someone-else';
    assert.equal(buildVendorStopShare(data), null, `${target}.${field}`);
  }
  assert.equal(buildVendorStopShare(), null);
});

test('invalid timestamps and coordinates fail closed without throwing', () => {
  for (const field of ['checkin_start_time', 'checkin_end_time']) {
    for (const value of [null, '', 'not-a-date', '2026-12-01T09:12:00', '2026-12-01', '2026-13-01T00:00:00Z']) {
      const data = fixture();
      data.checkIn[field] = value;
      assert.equal(buildVendorStopShare(data), null, `${field}=${value}`);
      assert.equal(formatVendorStopHours(data.checkIn), '');
    }
  }
  for (const [field, values] of [['checkin_latitude', [NaN, Infinity, 91, -91, '36.1', null]], ['checkin_longitude', [NaN, Infinity, 181, -181, '-119.1', null]]]) {
    for (const value of values) {
      const data = fixture();
      data.checkIn[field] = value;
      assert.equal(buildVendorStopShare(data), null, `${field}=${value}`);
    }
  }
  const reversed = fixture();
  reversed.checkIn.checkin_end_time = reversed.checkIn.checkin_start_time;
  assert.equal(buildVendorStopShare(reversed), null);
  assert.equal(buildVendorStopShare({ ...fixture(), now: new Date('bad') }), null);
});

test('sharing preserves the current host while clearing unrelated paths, queries and fragments', () => {
  const data = fixture();
  data.origin = 'https://preview.example.test/somewhere?private=value#old';
  const url = new URL(buildVendorStopShare(data).url);
  assert.equal(url.origin, 'https://preview.example.test');
  assert.equal(url.pathname, '/functions/shareVendorStop');
  assert.equal(url.hash, '');
  assert.deepEqual([...url.searchParams.keys()], ['vendorPin', 'vendorCheckIn']);
  for (const origin of [undefined, '', 'not a URL', 'javascript:alert(1)', 'file:///tmp/app']) {
    assert.equal(buildVendorStopShare({ ...fixture(), origin }), null);
  }
});

test('missing display address never substitutes an office address and duplicate pin names are omitted', () => {
  const data = fixture();
  data.pin.pin_name = ' yardit ';
  data.checkIn.checkin_display_address = ' ';
  const share = buildVendorStopShare(data);
  assert.equal(share.address, 'Location on map');
  assert.equal(share.text.split('\n').length, 4);
  assert.doesNotMatch(share.text, /Private office/);
  delete data.account.vendor_display_name;
  assert.equal(buildVendorStopShare(data).name, 'Yardit Business');
});
