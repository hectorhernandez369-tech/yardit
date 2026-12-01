import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { build } from 'esbuild';

const compiled = await build({
  entryPoints: ['base44/functions/getPublicVendorDirectory/entry.ts'], bundle: true, write: false, format: 'esm',
  plugins: [{ name: 'public-directory-client', setup(builder) {
    builder.onResolve({ filter: /^npm:@base44\/sdk/ }, () => ({ path: 'sdk', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: 'export const createClientFromRequest = req => req.client' }));
  } }],
});
const { default: handler } = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));

function matches(row, filter) {
  return Object.entries(filter).every(([key, rule]) => {
    if (key === '$and') return rule.every(term => matches(row, term));
    if (key === '$or') return rule.some(term => matches(row, term));
    if (key === '$nor') return !rule.some(term => matches(row, term));
    if (typeof rule !== 'object' || rule == null) return row[key] === rule;
    const value = row[key] ?? null;
    return Object.entries(rule).every(([op, target]) => {
      if (op === '$ne') return value !== target;
      if (op === '$in') return target.includes(value);
      if (op === '$nin') return !target.includes(value);
      if (op === '$gt') return value > target;
      if (op === '$lte') return value <= target;
      if (op === '$regex') return new RegExp(target.replace(/^\(\?i\)/, ''), 'i').test(value || '');
      throw Error('Unsupported fixture operator ' + op);
    });
  });
}

function entity(records) {
  return { async filter(query, options, limit, offset, fields) {
    const paged = typeof options === 'object';
    const spec = paged ? options : { sort: options, fields, limit };
    let rows = records.filter(row => matches(row, query));
    if (spec.sort) {
      const descending = spec.sort.startsWith('-');
      const key = spec.sort.replace(/^-/, '');
      rows.sort((a, b) => String(a[key]).localeCompare(String(b[key])) * (descending ? -1 : 1));
    }
    if (spec.distinct) rows = [...new Set(rows.map(row => row[spec.distinct]))].sort();
    const start = Number(spec.cursor || offset || 0);
    const items = rows.slice(start, start + spec.limit);
    // Deliberately return full records: the endpoint must also whitelist response fields.
    return paged ? { items, next_cursor: start + spec.limit < rows.length ? String(start + spec.limit) : null } : items;
  } };
}
const checkIn = (id, business, changes = {}) => ({
  id, vendor_account_id: business, vendor_pin_id: business + '-pin', status: 'live', created_date: id,
  checkin_latitude: 36.1, checkin_longitude: -119.1, checkin_start_time: '2000-01-01T08:00:00.000Z',
  checkin_end_time: '2100-11-05T10:00:00.000Z', ...changes,
});
function directory(accounts, stops = [], pins = accounts.map(a => ({ id: a.id + '-pin', vendor_account_id: a.id }))) {
  const entities = { VendorAccount: entity(accounts), VendorPinCheckIn: entity(stops), VendorPin: entity(pins) };
  return async body => {
    const req = new Request('https://example.test/directory', { method: 'POST', body: JSON.stringify(body) });
    req.client = { asServiceRole: { entities } };
    const response = await handler(req);
    return { ...await response.json(), status: response.status };
  };
}

test('a guest can discover every active vendor tier offline; internal and organizer-only accounts stay out', async () => {
  const vendor = { business_name: 'Coffee + Co', business_logo: 'logo.jpg', description: 'Cold brew',
    business_category: 'Coffee', owner_email: 'private@example.test', business_address: 'Private address', business_tax_id: 'private' };
  const rows = [
    { ...vendor, id: 'free', organization_type: 'vendor', subscription_status: 'inactive', vendor_origin: 'admin_auto_created' },
    ...['starter', 'pro', 'growth'].map(tier => ({ id: tier, vendor_tier: tier, business_name: tier })),
    { ...vendor, id: 'event-capable-vendor', vendor_tier: 'event_organizer', organization_type: 'food_truck' },
    ...['league_team', 'league', 'team', 'tournament_organizer', 'fair_organizer', 'school_organizer', 'event_organizer']
      .map(organization_type => ({ id: organization_type, organization_type })),
    { id: 'legacy-organizer', vendor_tier: 'event_organizer' },
    { id: 'demo', is_demo_vendor: true }, { id: 'internal', is_internal_admin_vendor: true }, { id: 'inactive', is_active: false },
  ];
  const call = directory(rows);
  const result = await call({});
  assert.equal(result.status, 200);
  assert.deepEqual(result.vendors.map(v => v.id).sort(), ['event-capable-vendor', 'free', 'growth', 'pro', 'starter']);
  for (const card of result.vendors) {
    assert.deepEqual(Object.keys(card).sort(), ['business_category','business_logo','business_name','description','id','live_checkin','live_until','vendor_display_name','vendor_slug'].sort());
    assert.equal(card.live_until, null);
  }
  assert.deepEqual((await call({ query: 'COFFEE + ' })).vendors.map(v => v.id).sort(), ['event-capable-vendor', 'free']);
  assert.deepEqual((await call({ query: '.*' })).vendors, []);
});

test('search and live filter run across the directory, with distinct businesses and a continuation past the first hundred check-ins', async () => {
  const id = n => String(n).padStart(3, '0');
  const accounts = Array.from({ length: 151 }, (_, n) => ({
    id: id(n), business_name: 'Shop ' + id(n), vendor_display_name: n === 150 ? 'Taco Express' : '',
    business_category: n >= 130 ? 'Sweets' : 'Coffee', is_active: true,
  }));
  const stops = accounts.map(a => checkIn(a.id, a.id));
  const pins = accounts.map((a, n) => ({ id: a.id + '-pin', vendor_account_id: a.id, is_active: n >= 110 }));
  pins.push({ id: 'last-pin-two', vendor_account_id: '150' });
  stops.push(checkIn('999', '150', { vendor_pin_id: 'last-pin-two', checkin_end_time: '2101-01-01T00:00:00.000Z' }));
  const call = directory(accounts, stops, pins);
  const collected = [];
  let cursor = null;
  do {
    const page = await call({ cursor, liveOnly: true });
    collected.push(...page.vendors);
    cursor = page.next_cursor;
  } while (cursor);
  assert.deepEqual(collected.map(v => v.id), accounts.slice(110).map(v => v.id));
  assert.equal(collected.at(-1).live_until, '2101-01-01T00:00:00.000Z');
  assert.equal((await call({ query: 'tACO eX', liveOnly: true })).vendors[0].id, '150');
  assert.equal((await call({ query: 'WeeTs' })).vendors.length, 21);
  const unfiltered = [];
  do {
    const page = await call({ cursor });
    unfiltered.push(...page.vendors.map(v => v.id));
    cursor = page.next_cursor;
  } while (cursor);
  assert.deepEqual(unfiltered, accounts.map(a => a.id));
});

test('live badges only cover active owned pins, valid coordinates, and started, unexpired public check-ins', async () => {
  const accounts = ['closed', 'future', 'expired', 'bad-coords', 'wrong-pin', 'valid'].map(id => ({ id }));
  const stops = [
    checkIn('a', 'closed', { status: 'ended' }),
    checkIn('b', 'future', { checkin_start_time: '2099-01-01T00:00:00.000Z' }),
    checkIn('c', 'expired', { checkin_end_time: '2001-01-01T00:00:00.000Z' }),
    checkIn('d', 'bad-coords'), checkIn('e', 'bad-coords', { checkin_longitude: 181 }),
    checkIn('f', 'wrong-pin', { vendor_pin_id: 'valid-pin' }), checkIn('g', 'valid'),
  ];
  const call = directory(accounts, stops);
  assert.deepEqual((await call({ liveOnly: true })).vendors.map(a => a.id), ['valid']);
  assert.deepEqual((await call({})).vendors.filter(a => a.live_until).map(a => a.id), ['valid']);
  assert.equal((await call({ query: { $ne: '' } })).status, 400);
  assert.equal((await call({ query: 'x'.repeat(101) })).status, 400);
  assert.equal((await call({ cursor: {} })).status, 400);
});

test('mixed map suggestions find the registered public name across accents and crowded pages', async () => {
  const generic = Array.from({ length: 30 }, (_, n) => ({
    id: 'generic-' + n, business_name: 'A Catering Vendor ' + n, business_category: 'Jalapeno Grill',
  }));
  const partial = { id: 'partial', business_name: 'A Taste of Jalapeño Grill' };
  const exact = { id: 'exact', business_name: 'The Jalapeño Grill', organization_type: 'food_truck' };
  const call = directory([...generic, partial, exact,
    { ...exact, id: 'inactive', is_active: false }, { ...exact, id: 'demo', is_demo_vendor: true },
    { ...exact, id: 'internal', is_internal_admin_vendor: true },
  ]);
  for (const query of ['Jalapeno Grill', 'jalapeño grill', 'THE JALAPEÑO GRILL'.normalize('NFD')]) {
    const page = await call({ query, includeOrganizers: true });
    assert.equal(page.status, 200);
    assert.equal(page.vendors.length, 24);
    assert.deepEqual(page.vendors.slice(0, 2).map(row => row.id), ['exact', 'partial']);
    assert.equal(page.vendors[0].organization_type, 'food_truck');
    assert.equal(new Set(page.vendors.map(row => row.id)).size, 24);
    assert.ok(page.next_cursor);
    assert.equal(page.more_name_matches, false);
    const last = await call({ query, includeOrganizers: true, cursor: page.next_cursor });
    assert.equal(last.vendors.length, 8);
    assert.equal(last.next_cursor, null);
  }
});

test('mixed maps include public organizers, preserve private fields, and fold apostrophes within names', async () => {
  const call = directory([
    { id: 'market', organization_type: 'event_organizer', business_name: 'O’Reilly’s Cafe\u0301', owner_email: 'private' },
    { id: 'truck', business_name: "Rosa's Tacos", vendor_tier: 'free' },
    { id: 'legacy', business_name: 'Main Street Events', vendor_tier: 'event_organizer' },
  ]);
  for (const query of ["O'reilly's Café", 'oreillys cafe', 'O’Reilly’s Café']) {
    const mixed = await call({ query, includeOrganizers: true });
    assert.deepEqual(mixed.vendors.map(v => v.id), ['market']);
    assert.equal(mixed.vendors[0].organization_type, 'event_organizer');
    assert.equal('owner_email' in mixed.vendors[0], false);
    assert.deepEqual((await call({ query })).vendors, []);
  }
  assert.equal((await call({ query: 'Rosas Tacos' })).vendors[0].id, 'truck');
  assert.equal((await call({ query: 'Main Street', includeOrganizers: true })).vendors[0].organization_type, 'event_organizer');
  assert.deepEqual((await call({ query: "''", includeOrganizers: true })).vendors, []);
  assert.deepEqual((await call({ query: '.*', includeOrganizers: true })).vendors, []);
  assert.equal((await call({ query: 'Market', includeOrganizers: 'true' })).status, 400);
});

test('all same-name accounts page before partial names and category matches, with either spacing', async () => {
  const exact = Array.from({ length: 53 }, (_, n) => ({
    id: 'exact-' + n, business_name: n % 2 ? 'YARDIT' : 'Yard It', business_category: 'Yardit',
  }));
  const otherNames = Array.from({ length: 30 }, (_, n) => ({
    id: 'partial-' + n, business_name: 'New Yardit ' + n, business_category: 'Yardit',
  }));
  const call = directory([...otherNames, ...exact, { id: 'category', business_category: 'Yard It' }]);
  for (const query of ['Yardit', 'yard it']) {
    const results = [];
    let cursor = null;
    do {
      const page = await call({ query, includeOrganizers: true, cursor });
      assert.equal(page.status, 200);
      results.push(...page.vendors);
      assert.equal(page.more_name_matches, results.length < 83);
      cursor = page.next_cursor;
    } while (cursor);
    assert.equal(results.length, 84);
    assert.equal(new Set(results.map(row => row.id)).size, 84);
    assert.ok(results.slice(0, 53).every(row => row.id.startsWith('exact-')));
    assert.ok(results.slice(53, 83).every(row => row.id.startsWith('partial-')));
    assert.ok(results.slice(0, 83).every(row => row.name_match === true));
    assert.equal(results.at(-1).id, 'category');
    assert.equal(results.at(-1).name_match, false);
  }
  assert.equal((await call({ query: 'yard it', includeOrganizers: true, cursor: '4:bad' })).status, 400);
});

test('search exposes only the current public pin and check-in IDs and falls back to an offline profile', async () => {
  const accounts = [
    { id: 'org', business_name: 'YARDIT', organization_type: 'event_organizer' },
    { id: 'offline', business_name: 'Yard It' },
  ];
  const pins = [
    { id: 'short', vendor_account_id: 'org' }, { id: 'long', vendor_account_id: 'org' },
    { id: 'off', vendor_account_id: 'org', is_active: false },
  ];
  const stops = [
    checkIn('1', 'org', { vendor_pin_id: 'long', checkin_end_time: '2199-01-01T00:00:00Z' }),
    checkIn('3', 'org', { vendor_pin_id: 'long', checkin_end_time: '2101-01-01T00:00:00Z', private_note: 'private' }),
    checkIn('4', 'org', { vendor_pin_id: 'short' }),
    checkIn('5', 'org', { vendor_pin_id: 'off', checkin_end_time: '2199-01-01T00:00:00Z' }),
  ];
  const response = await directory(accounts, stops, pins)({ query: 'yard it', includeOrganizers: true });
  const active = response.vendors.find(row => row.id === 'org');
  assert.deepEqual(active.live_checkin, {vendor_pin_id: 'long', id: '3', checkin_end_time: '2101-01-01T00:00:00.000Z'});
  assert.equal(active.live_until, active.live_checkin.checkin_end_time);
  assert.equal(response.vendors.find(row => row.id === 'offline').live_checkin, null);
});

test('selecting an account rechecks its public status and live check-in at tap time', async () => {
  const accountId = '100000000000000000000001';
  const internalId = '100000000000000000000002';
  const demoId = '100000000000000000000003';
  const hiddenId = '100000000000000000000004';
  const accounts = [
    { id: accountId, business_name: 'YARDIT', organization_type: 'event_organizer' },
    { id: internalId, is_internal_admin_vendor: true }, { id: demoId, is_demo_vendor: true },
    { id: hiddenId, is_active: false },
  ];
  const stops = [];
  const call = directory(accounts, stops);
  assert.equal((await call({ accountId })).account.live_checkin, null);
  stops.push(checkIn('fresh-stop', accountId));
  const current = (await call({ accountId })).account;
  assert.equal(current.organization_type, 'event_organizer');
  assert.equal(current.live_checkin.id, 'fresh-stop');
  stops[0].status = 'ended';
  assert.equal((await call({ accountId })).account.live_checkin, null);
  for (const id of [internalId, demoId, hiddenId, '999999999999999999999999']) {
    assert.equal((await call({ accountId: id })).account, null);
  }
  for (const invalid of [null, {}, '$ne', '']) assert.equal((await call({ accountId: invalid })).status, 400);
});
