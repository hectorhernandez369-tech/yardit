import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { isCurrentPublicCheckIn, liveCheckInWindow } from '../../shared/vendorCheckInAlerts.ts';

const PAGE_SIZE = 24;
const publicFields = ['id', 'business_name', 'vendor_display_name', 'business_category', 'business_logo', 'vendor_slug', 'description'];
const stopFields = ['vendor_account_id', 'vendor_pin_id', 'status', 'checkin_start_time', 'checkin_end_time', 'checkin_latitude', 'checkin_longitude'];
const organizerTypes = ['event_organizer', 'fair_organizer', 'school_organizer', 'tournament_organizer', 'team', 'league', 'league_team'];

function directoryQuery(search) {
  const conditions: Record<string, unknown>[] = [
    { is_active: { $ne: false } },
    { is_internal_admin_vendor: { $ne: true } },
    { is_demo_vendor: { $ne: true } },
    { organization_type: { $nin: organizerTypes } },
    // Records predating organization_type used the event_organizer tier to identify organizer accounts.
    { $nor: [{ vendor_tier: 'event_organizer', organization_type: { $in: [null, ''] } }] },
  ];
  if (search) {
    const literal = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = { $regex: '(?i)' + literal };
    conditions.push({ $or: [{ vendor_display_name: match }, { business_name: match }, { business_category: match }] });
  }
  return { $and: conditions };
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

async function summarize(entities, accounts, timestamp) {
  const live = await liveUntilByVendor(entities, accounts, timestamp);
  return accounts.map(account => ({
    ...Object.fromEntries(publicFields.map(field => [field, account[field] || ''])),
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
      || (body.liveOnly != null && typeof body.liveOnly !== 'boolean')
      || (body.cursor != null && (typeof body.cursor !== 'string' || body.cursor.length > 4096))) {
      return Response.json({ error: 'Invalid directory search.' }, { status: 400 });
    }
    const entities = createClientFromRequest(req).asServiceRole.entities;
    const query = directoryQuery(body.query?.trim());
    const timestamp = Date.now();
    if (body.liveOnly) return Response.json(await checkedInVendors(entities, query, body.cursor, timestamp));

    const page = await entities.VendorAccount.filter(query, { sort: 'business_name', fields: publicFields, cursor: body.cursor, limit: PAGE_SIZE });
    return Response.json({ vendors: await summarize(entities, page.items, timestamp), next_cursor: page.next_cursor || null });
  } catch (error) {
    const invalidCursor = error?.status === 400 || error?.response?.status === 400;
    return Response.json({ error: invalidCursor ? 'Invalid directory search.' : 'Could not load the vendor directory.' }, { status: invalidCursor ? 400 : 500 });
  }
}
