import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['base44/shared/vendorCheckInAlerts.ts'], format: 'esm', bundle: true, write: false,
});
const { getPublicAlertStop, matchingVendorAlert, vendorStopPath } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64')
);

const stop = {
  checkIn: { id: 'stop', vendor_account_id: 'business', vendor_pin_id: 'truck', status: 'live',
    checkin_latitude: 36, checkin_longitude: -119, checkin_start_time: '2000-01-01T00:00:00Z',
    checkin_end_time: '2100-01-01T00:00:00Z' },
  pin: { id: 'truck' }, vendor: { id: 'business', owner_user_id: 'owner' },
};
const shopper = { id: 'shopper', primary_latitude: 36, primary_longitude: -119, primary_address_verified: true };
const follow = { area_latitude: 36, area_longitude: -119, radius_miles: 5, is_following: true, subscription_enabled: true };

test('a saved area works independently of device location or verified home', () => {
  assert.deepEqual(matchingVendorAlert(stop, { id: 'shopper' }, follow, null), { type: 'vendor_subscription', distance: 0 });
  assert.equal(matchingVendorAlert(stop, shopper, { ...follow, area_latitude: 38 }, null), null);
  assert.equal(matchingVendorAlert(stop, shopper, { ...follow, area_latitude: 120 }, null), null);
  assert.equal(matchingVendorAlert(stop, shopper, { ...follow, is_following: false }, null), null);
  assert.equal(matchingVendorAlert(stop, shopper, { ...follow, subscription_enabled: false }, null), null);
  assert.equal(matchingVendorAlert(stop, { ...shopper, id: 'owner' }, follow, null), null);
});

test('old opt-ins use verified home, and an out-of-range per-vendor alert cannot mask the general preference', () => {
  assert.equal(matchingVendorAlert(stop, shopper, { subscription_enabled: true }, null).type, 'vendor_subscription');
  assert.equal(matchingVendorAlert(stop, { ...shopper, primary_address_verified: false }, { subscription_enabled: true }, null), null);
  const general = { vendor_near_me_push_enabled: true, vendor_near_me_radius_miles: 5 };
  assert.equal(matchingVendorAlert(stop, shopper, { ...follow, area_latitude: 38 }, general).type, 'vendor_checkin');
  assert.equal(matchingVendorAlert(stop, shopper, follow, general).type, 'vendor_subscription');
});

test('the destination identifies the individual truck and stop, and only public, current stops qualify', async () => {
  let latest = stop.checkIn;
  const current = { ...stop.checkIn };
  const pin = { ...stop.pin };
  const vendor = { ...stop.vendor };
  const entities = {
    VendorPinCheckIn: { filter: async query => [query.id ? current : latest] },
    VendorPin: { filter: async () => [pin] },
    VendorAccount: { filter: async () => [vendor] },
  };
  const resolve = () => getPublicAlertStop(entities, 'stop');
  assert.equal(vendorStopPath(await resolve()), '/?vendorPin=truck&vendorCheckIn=stop');
  pin.is_active = false;
  assert.equal(await resolve(), null);
  pin.is_active = true;
  vendor.is_active = false;
  assert.equal(await resolve(), null);
  vendor.is_active = true;
  latest = { id: 'next-stop' };
  assert.equal(await resolve(), null);
  latest = current;
  current.checkin_end_time = '2000-01-02T00:00:00Z';
  assert.equal(await resolve(), null);
});
