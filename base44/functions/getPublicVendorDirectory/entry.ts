import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { isCurrentPublicCheckIn, liveCheckInWindow } from '../../shared/vendorCheckInAlerts.ts';

const PAGE_SIZE = 24;
const publicFields = ['id', 'business_name', 'vendor_display_name', 'business_category', 'business_logo', 'vendor_slug', 'description'];
const stopFields = ['id', 'vendor_account_id', 'vendor_pin_id', 'status', 'checkin_start_time', 'checkin_end_time', 'checkin_latitude', 'checkin_longitude'];
const organizerTypes = ['event_organizer', 'fair_organizer', 'school_organizer', 'tournament_organizer', 'team', 'league', 'league_team'];

const mapProfileFields = [...publicFields, 'organization_type', 'vendor_tier'];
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
    if (previousWasLetter && letters.test(char)) pieces.push("['’\\s]?");
    if (char === ' ') pieces.push('\\s*');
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

async function mapProfileSuggestions(entities, text: string, timestamp: number, cursor?: string) {
  const pattern = searchPattern(text.replace(/^the\s+/i, ''));
  const exactNames = matchingFields(nameFields, '^\\s*(?:the\\s+)?' + pattern + '\\s*$');
  const otherNames = matchingFields(nameFields, pattern);
  // Disjoint tiers let the cursor move past all same-name accounts without duplicates.
  const tiers = [
    exactNames,
    { $and: [otherNames, { $nor: [exactNames] }] },
    { $and: [matchingFields(['business_category'], pattern), { $nor: [otherNames] }] },
  ];
  const continuation = cursor ? /^([0-2]):(.*)$/s.exec(cursor) : null;
  if (cursor && !continuation) throw Object.assign(new Error('Invalid map cursor'), { status: 400 });
  let tier = continuation ? Number(continuation[1]) : 0;
  let pageCursor = continuation?.[2] || null;
  const accounts = [];
  const nameMatches = new Set();
  let nextCursor = null;
  for (; tier < tiers.length; tier++) {
    const remaining = PAGE_SIZE - accounts.length;
    const page = await entities.VendorAccount.filter(directoryQuery(true, tiers[tier]), {
      sort: 'id', fields: mapProfileFields, limit: remaining || 1, cursor: pageCursor,
    });
    if (!remaining && page.items.length) {
      nextCursor = tier + ':';
      break;
    }
    accounts.push(...page.items);
    if (tier < 2) for (const account of page.items) nameMatches.add(account.id);
    if (page.next_cursor) {
      nextCursor = tier + ':' + page.next_cursor;
      break;
    }
    pageCursor = null;
  }
  const cards = await summarize(entities, accounts, timestamp, true);
  return {
    vendors: cards.map(card => ({ ...card, name_match: nameMatches.has(card.id) })),
    next_cursor: nextCursor,
    more_name_matches: !!nextCursor && tier < 2,
  };
}

async function liveCheckInByVendor(entities, accounts, timestamp) {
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
      if (!stop.id) continue;
      const current = live.get(stop.vendor_account_id);
      const byEnd = current ? Date.parse(stop.checkin_end_time) - Date.parse(current.checkin_end_time) : 1;
      const byStart = current ? Date.parse(stop.checkin_start_time) - Date.parse(current.checkin_start_time) : 0;
      if (byEnd > 0 || (byEnd === 0 && (byStart > 0 || (byStart === 0 && stop.id > current.id)))) {
        live.set(stop.vendor_account_id, stop);
      }
    }
    cursor = page.next_cursor;
  } while (cursor && pins.size);
  return live;
}

async function summarize(entities, accounts, timestamp, includeType = false) {
  const live = await liveCheckInByVendor(entities, accounts, timestamp);
  return accounts.map(account => {
    const stop = live.get(account.id);
    const liveUntil = stop ? new Date(stop.checkin_end_time).toISOString() : null;
    return {
      ...Object.fromEntries(publicFields.map(field => [field, account[field] || ''])),
      ...(includeType && {
        organization_type: account.organization_type || (account.vendor_tier === 'event_organizer' ? 'event_organizer' : 'vendor'),
      }),
      live_until: liveUntil,
      live_checkin: stop ? { vendor_pin_id: stop.vendor_pin_id, id: stop.id, checkin_end_time: liveUntil } : null,
    };
  });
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
      || (Object.hasOwn(body, 'accountId') && (typeof body.accountId !== 'string' || !/^[a-f0-9]{24}$/i.test(body.accountId)))
      || (body.query != null && (typeof body.query !== 'string' || body.query.length > 100))
      || (body.includeOrganizers != null && typeof body.includeOrganizers !== 'boolean')
      || (body.liveOnly != null && typeof body.liveOnly !== 'boolean')
      || (body.cursor != null && (typeof body.cursor !== 'string' || body.cursor.length > 4096))) {
      return Response.json({ error: 'Invalid directory search.' }, { status: 400 });
    }
    const entities = createClientFromRequest(req).asServiceRole.entities;
    const search = body.query?.trim();
    const timestamp = Date.now();
    // Refresh the account status before deciding whether to open the live stop.
    if (body.accountId) {
      const accounts = await entities.VendorAccount.filter(directoryQuery(true, { id: body.accountId }), 'id', 1, 0, mapProfileFields);
      const [account] = await summarize(entities, accounts, timestamp, true);
      return Response.json({ account: account || null });
    }
    if (search && body.includeOrganizers && !body.liveOnly) {
      return Response.json(await mapProfileSuggestions(entities, search, timestamp, body.cursor));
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
