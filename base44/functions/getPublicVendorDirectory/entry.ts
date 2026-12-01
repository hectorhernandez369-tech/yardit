import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { isCurrentPublicCheckIn, liveCheckInWindow } from '../../shared/vendorCheckInAlerts.ts';

const PAGE_SIZE = 24;
const publicFields = ['id', 'business_name', 'vendor_display_name', 'business_category', 'business_logo', 'vendor_slug', 'description'];
const stopFields = ['vendor_account_id', 'vendor_pin_id', 'status', 'checkin_start_time', 'checkin_end_time', 'checkin_latitude', 'checkin_longitude'];
const organizerTypes = ['event_organizer', 'fair_organizer', 'school_organizer', 'tournament_organizer', 'team', 'league', 'league_team'];

const nameFields = ['vendor_display_name', 'business_name'];
const accentForms: Record<string, string> = {
  a: 'aàáâãäåāăą', c: 'cçćč', d: 'dď', e: 'eèéêëēĕėęě',
  g: 'gğ', i: 'iìíîïīĭį', l: 'lł', n: 'nñńň', o: 'oòóôõöøōŏő',
  r: 'rř', s: 'sśšş', t: 'tťţ', u: 'uùúûüūŭůűų', y: 'yýÿ', z: 'zźżž',
};

function searchPattern(text: string) {
  const folded = text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/(\p{L})['’](?=\p{L})/gu, '$1').replace(/\s+/g, ' ');
  if (!folded) return '(?!)';
  const letters = /\p{L}/u;
  const pieces: string[] = [];
  let previousWasLetter = false;
  for (const char of folded) {
    if (previousWasLetter && letters.test(char)) pieces.push("['’]?");
    if (char === ' ') pieces.push('\\s+');
    else if (letters.test(char)) {
      // Match both composed letters and names stored with a separate combining mark.
      pieces.push((accentForms[char] ? '[' + accentForms[char] + ']' : char) + '[\u0300-\u036f]*');
    } else pieces.push(char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    previousWasLetter = letters.test(char);
  }
  return pieces.join('');
}

function matchingFields(fields: string[], pattern: string) {
  const match = { $regex: '(?i)' + pattern };
  return { $or: fields.map(field => ({ [field]: match })) };
}

function directoryQuery(includeOrganizers: boolean, search?: Record<string, unknown>) {
  const conditions: Record<string, unknown>[] = [
    { is_active: { $ne: false } },
    { is_internal_admin_vendor: { $ne: true } },
    { is_demo_vendor: { $ne: true } },
  ];
  if (!includeOrganizers) conditions.push(
    { organization_type: { $nin: organizerTypes } },
    // Records predating organization_type used the event_organizer tier to identify organizer accounts.
    { $nor: [{ vendor_tier: 'event_organizer', organization_type: { $in: [null, ''] } }] },
  );
  if (search) conditions.push(search);
  return { $and: conditions };
}

async function mapProfileSuggestions(entities, text: string, timestamp: number) {
  const pattern = searchPattern(text.replace(/^the\s+/i, ''));
  const matches = [
    matchingFields(nameFields, '^\\s*(?:the\\s+)?' + pattern + '\\s*$'),
    matchingFields(nameFields, pattern),
    matchingFields(['business_category'], pattern),
  ];
  // Fetch exact names independently so a page of similar businesses or category matches cannot hide them.
  const groups = await Promise.all(matches.map(match => entities.VendorAccount.filter(directoryQuery(true, match), {
    sort: 'business_name', fields: [...publicFields, 'organization_type', 'vendor_tier'], limit: PAGE_SIZE,
  })));
  const accounts = new Map();
  for (const group of groups) {
    for (const account of group.items) {
      if (!accounts.has(account.id)) accounts.set(account.id, account);
    }
  }
  const cards = await summarize(entities, [...accounts.values()].slice(0, PAGE_SIZE), timestamp, true);
  return { vendors: cards, next_cursor: null };
}

async function liveUntilByVendor(entities, accounts, timestamp) {
  const live = new Map();
  if (!accounts.length) return live;
  const ids = accounts.map(account => account.id);
  const accountFilter = { vendor_account_id: { $in: ids } };
  const stopQuery = { ...accountFilter, ...liveCheckInWindow(timestamp) };
  const pins = new Map();
  let cursor;
  do {
    const page = await entities.VendorPin.filter({ ...accountFilter, is_active: { $ne: false } }, {
      fields: ['id', 'vendor_account_id'], limit: 200, cursor,
    });
    for (const pin of page.items) pins.set(pin.id, pin.vendor_account_id);
    cursor = page.next_cursor;
  } while (cursor);
  if (!pins.size) return live;

  // The public pin lookup picks its newest current check-in; an older row cannot override it.
  do {
    const page = await entities.VendorPinCheckIn.filter(stopQuery, { sort: '-created_date', fields: stopFields, limit: 200, cursor });
    for (const stop of page.items) {
      if (pins.get(stop.vendor_pin_id) !== stop.vendor_account_id) continue;
      pins.delete(stop.vendor_pin_id);
      if (!isCurrentPublicCheckIn(stop, timestamp)) continue;
      const until = Date.parse(stop.checkin_end_time);
      live.set(stop.vendor_account_id, Math.max(until, live.get(stop.vendor_account_id) || 0));
    }
    cursor = page.next_cursor;
  } while (cursor && pins.size);
  return live;
}

async function summarize(entities, accounts, timestamp, includeType = false) {
  const live = await liveUntilByVendor(entities, accounts, timestamp);
  return accounts.map(account => ({
    ...Object.fromEntries(publicFields.map(field => [field, account[field] || ''])),
    ...(includeType && {
      organization_type: account.organization_type || (account.vendor_tier === 'event_organizer' ? 'event_organizer' : 'vendor'),
    }),
    live_until: live.has(account.id) ? new Date(live.get(account.id)).toISOString() : null,
  }));
}

async function checkedInVendors(entities, query, afterId, timestamp) {
  // Start at live check-ins so an offline vendor population of any size can't bury the first result.
  const current = { ...liveCheckInWindow(timestamp), ...(afterId ? { vendor_account_id: { $gt: afterId } } : {}) };
  const vendors = [];
  let cursor;
  do {
    const page = await entities.VendorPinCheckIn.filter(current, { distinct: 'vendor_account_id', limit: 100, cursor });
    if (page.items.length) {
      const accounts = await entities.VendorAccount.filter({ ...query, id: { $in: page.items } }, 'id', page.items.length, 0, publicFields);
      const cards = await summarize(entities, accounts, timestamp);
      vendors.push(...cards.filter(card => card.live_until));
    }
    cursor = page.next_cursor;
  } while (vendors.length <= PAGE_SIZE && cursor);
  const hasMore = vendors.length > PAGE_SIZE;
  return { vendors: vendors.slice(0, PAGE_SIZE), next_cursor: hasMore ? vendors[PAGE_SIZE - 1].id : null };
}

export default async function(req) {
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || (body.query != null && (typeof body.query !== 'string' || body.query.length > 100))
      || (body.includeOrganizers != null && typeof body.includeOrganizers !== 'boolean')
      || (body.liveOnly != null && typeof body.liveOnly !== 'boolean')
      || (body.cursor != null && (typeof body.cursor !== 'string' || body.cursor.length > 4096))) {
      return Response.json({ error: 'Invalid directory search.' }, { status: 400 });
    }
    const entities = createClientFromRequest(req).asServiceRole.entities;
    const search = body.query?.trim();
    const timestamp = Date.now();
    if (search && body.includeOrganizers && !body.liveOnly) {
      return Response.json(await mapProfileSuggestions(entities, search, timestamp));
    }
    const query = directoryQuery(false, search && matchingFields([...nameFields, 'business_category'], searchPattern(search)));
    if (body.liveOnly) return Response.json(await checkedInVendors(entities, query, body.cursor, timestamp));

    const page = await entities.VendorAccount.filter(query, { sort: 'business_name', fields: publicFields, cursor: body.cursor, limit: PAGE_SIZE });
    return Response.json({ vendors: await summarize(entities, page.items, timestamp), next_cursor: page.next_cursor || null });
  } catch (error) {
    const invalidCursor = error?.status === 400 || error?.response?.status === 400;
    return Response.json({ error: invalidCursor ? 'Invalid directory search.' : 'Could not load the vendor directory.' }, { status: invalidCursor ? 400 : 500 });
  }
}
