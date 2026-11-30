import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const result = await build({
  entryPoints: ['base44/functions/manageVendorFollow/entry.ts'],
  bundle: true, write: false, format: 'esm', platform: 'node',
  plugins: [{
    name: 'authenticated-test-client',
    setup(builder) {
      builder.onResolve({ filter: /^npm:@base44\/sdk/ }, () => ({ path: 'sdk', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export const createClientFromRequest = req => req.client;',
      }));
    },
  }],
});
const { default: handler } = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));

function fixture(rows = []) {
  const entity = {
    async filter(query, { distinct, limit, cursor }) {
      let items = rows.filter(row => row.user_id === query.user_id);
      if (query.$or) items = items.filter(row => row.is_following || row.subscription_enabled);
      if (query.vendor_account_id?.$in) items = items.filter(row => query.vendor_account_id.$in.includes(row.vendor_account_id));
      else if (query.vendor_account_id) items = items.filter(row => row.vendor_account_id === query.vendor_account_id);
      if (distinct) items = [...new Set(items.map(row => row[distinct]))];
      const start = Number(cursor || 0);
      return { items: items.slice(start, start + limit), next_cursor: items.length > start + limit ? String(start + limit) : null };
    },
    async update(id, values) {
      return Object.assign(rows.find(row => row.id === id), values);
    },
    async upsert([values]) {
      const existing = rows.find(row => row.user_id === values.user_id && row.vendor_account_id === values.vendor_account_id);
      if (existing) return { records: [Object.assign(existing, values)] };
      const row = { id: String(rows.length + 1), subscription_enabled: false, ...values };
      rows.push(row);
      return { records: [row] };
    },
    async deleteMany(query) {
      const remaining = rows.filter(row => row.user_id !== query.user_id || row.vendor_account_id !== query.vendor_account_id);
      rows.splice(0, rows.length, ...remaining);
    },
  };
  return async function call(action, fields = {}, user = { id: 'shopper' }) {
    const client = {
      auth: { me: async () => user },
      asServiceRole: { entities: {
        VendorNotificationSubscription: entity,
        VendorAccount: { filter: async ({ id }) => id === 'taco' ? [{ id, owner_user_id: 'vendor' }] : [] },
      } },
    };
    const request = new Request('https://yardit.app', {
      method: 'POST', body: JSON.stringify({ vendor_account_id: 'taco', action, ...fields }),
    });
    const response = await handler(Object.assign(request, { client }));
    return { status: response.status, ...await response.json() };
  };
}

test('a follow is free of push/location requirements; opting out or unfollowing has distinct effects', async () => {
  const call = fixture();
  assert.equal((await call('follow')).subscription.subscription_enabled, false);
  const chosen = { radius_miles: 5, area_latitude: 0, area_longitude: -119.1, area_label: 'Work' };
  assert.deepEqual((await call('set_alerts', { subscription_enabled: true, ...chosen })).subscription,
    { vendor_account_id: 'taco', is_following: true, subscription_enabled: true, ...chosen });
  assert.equal((await call('follow')).subscription.subscription_enabled, true);
  const muted = (await call('set_alerts', { subscription_enabled: false })).subscription;
  assert.equal(muted.is_following, true);
  assert.equal(muted.subscription_enabled, false);
  assert.equal(muted.area_label, 'Work');
  assert.equal((await call('list')).subscriptions.length, 1);
  assert.equal((await call('unfollow')).subscription, null);
  assert.equal((await call('get')).subscription, null);
  assert.equal((await call('set_alerts', { subscription_enabled: false })).subscription, null);
  assert.deepEqual((await call('list')).subscriptions, []);
});

test('opt-in validates the selected area and radius before creating a follow, and supports an explicitly chosen verified home', async () => {
  const call = fixture();
  const enable = { subscription_enabled: true, radius_miles: 5 };
  for (const invalid of [{}, { area_latitude: null, area_longitude: 0 }, { area_latitude: 0, area_longitude: 181 }, { area_latitude: 0, area_longitude: 0, radius_miles: 3 }]) {
    assert.equal((await call('set_alerts', { ...enable, ...invalid })).status, 400);
  }
  assert.equal((await call('get')).subscription, null);
  const home = { id: 'shopper', data: { primary_address_verified: true, primary_latitude: 35, primary_longitude: -119 } };
  const sub = (await call('set_alerts', { ...enable, use_home: true }, home)).subscription;
  assert.equal(sub.is_following, true);
  assert.equal(sub.area_label, 'Home');
  assert.equal(sub.area_latitude, 35);
});

test('authenticated ownership governs reads and writes, including unfollowing an unavailable page', async () => {
  const call = fixture([{ id: 'a', user_id: 'shopper', vendor_account_id: 'old', subscription_enabled: true }]);
  assert.equal((await call('list', {}, null)).status, 401);
  assert.equal((await call('follow', {}, { id: 'vendor' })).status, 403);
  assert.equal((await call('follow', { vendor_account_id: 'old' })).status, 404);
  assert.equal((await call('follow', { user_id: 'another-shopper' })).subscription.is_following, true);
  assert.deepEqual((await call('list', {}, { id: 'another-shopper' })).subscriptions, []);
  await call('unfollow', { user_id: 'shopper' }, { id: 'another-shopper' });
  assert.equal((await call('get')).subscription.is_following, true);
  assert.equal((await call('unfollow', { vendor_account_id: 'old' })).status, 200);
  assert.equal((await call('get', { vendor_account_id: 'old' })).subscription, null);
  const schema = JSON.parse(readFileSync('base44/entities/VendorNotificationSubscription.jsonc', 'utf8'));
  assert.equal(schema.rls.read['data.user_id'], '{{user.id}}');
  for (const operation of ['create', 'update', 'delete']) assert.equal(schema.rls[operation].user_condition.role, 'admin');
});

test('legacy opt-ins appear once across pages, old opt-outs stay excluded, and muting wins over a duplicate', async () => {
  const legacy = (id, vendor, enabled) => ({ id, user_id: 'shopper', vendor_account_id: vendor, subscription_enabled: enabled });
  const rows = [legacy(1, 'taco', true), legacy(2, 'taco', true), legacy(3, 'inactive', false)];
  for (let i = 0; i < 45; i++) rows.push(legacy(10 + i, 'shop' + i, true));
  const call = fixture(rows);
  const first = await call('list');
  const next = await call('list', { cursor: first.next_cursor });
  assert.equal(first.subscriptions.length, 40);
  assert.equal(next.next_cursor, null);
  assert.equal(new Set([...first.subscriptions, ...next.subscriptions].map(row => row.vendor_account_id)).size, 46);
  assert.equal((await call('get')).subscription.subscription_enabled, true);
  await call('set_alerts', { subscription_enabled: false });
  assert.equal((await call('get')).subscription.subscription_enabled, false);
  assert.equal((await call('get', { vendor_account_id: 'inactive' })).subscription, null);
  await call('unfollow');
  assert.equal((await call('get')).subscription, null);
});
