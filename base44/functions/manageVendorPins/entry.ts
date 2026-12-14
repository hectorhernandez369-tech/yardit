import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { checkInError, isFreeVendor, isPublicVendor, isVendorOwner } from '../../shared/vendorAccess.ts';

const fail = (error, status = 400) => Response.json({ error }, { status });
const ok = data => Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
const active = (stop, now) => ['live', 'paused'].includes(stop.status) && Date.parse(stop.checkin_end_time) > now;
const select = (obj, fields) => Object.fromEntries(fields.filter(k => Object.hasOwn(obj, k)).map(k => [k, obj[k]]));

function validAssignment(link, account) {
  return ['accepted', 'active'].includes(link.status) && !isFreeVendor(account) &&
    (link.created_by_id === account.owner_user_id || (link.created_by && link.created_by === account.owner_email));
}

async function listAssigned(entities, user) {
  if (!user.email) return ok({ accounts: [] });
  const links = await entities.VendorAuthorizedUser.filter({ authorized_email: user.email.toLowerCase() });
  const ids = [...new Set(links.map(link => link.vendor_account_id))];
  if (!ids.length) return ok({ accounts: [] });
  const accounts = await entities.VendorAccount.filter({ id: { $in: ids }, is_active: { $ne: false } });
  return ok({ accounts: accounts.filter(account => links.some(link =>
    link.vendor_account_id === account.id && validAssignment(link, account))).map(account => select(account, [
      'id', 'business_name', 'vendor_display_name', 'business_category', 'vendor_tier', 'vendor_slug',
      'business_logo', 'is_active', 'organization_type', 'vendor_profile_public', 'description',
    ])) });
}

async function savePin(entities, account, pins, pin, body, stops, now) {
  const values = body.values || {};
  if (body.action === 'schedule') {
    if (!pin || isFreeVendor(account)) return fail('Scheduling is unavailable for this pin.', 403);
    const fields = select(values, ['scheduled_date', 'scheduled_start_time', 'scheduled_end_time',
      'recurring_schedule', 'scheduled_location_label', 'scheduled_lat', 'scheduled_lng',
      'schedule_status', 'schedule_notes', 'scheduled_by_user_id', 'scheduled_by_name']);
    return ok({ pin: await entities.VendorPin.update(pin.id, fields) });
  }
  const fields = select(values, ['pin_name', 'description', 'is_active', 'pin_logo_url', 'assigned_users', 'pin_icon_style']);
  if (!String(fields.pin_name ?? pin?.pin_name ?? '').trim()) return fail('Enter a name for this pin.');
  if (fields.is_active === false && stops.some(stop => stop.vendor_pin_id === pin?.id && active(stop, now))) {
    return fail('End this check-in before removing your pin.', 409);
  }
  const tier = account.vendor_tier || 'free';
  const allowance = { free: 1, starter: 1, pro: 1, growth: 2, event_organizer: 5 }[tier] || 1;
  const limit = allowance + (tier === 'free' ? 0 : Number(account.extra_pins_count || 0));
  if ((!pin || (pin.is_active === false && fields.is_active === true)) &&
      pins.filter(item => item.is_active !== false).length >= limit) return fail('Your plan’s pin limit has been reached.', 409);
  if (['free', 'starter'].includes(tier)) fields.pin_icon_style = 'default';
  if (tier === 'free') fields.assigned_users = [];
  const saved = pin ? await entities.VendorPin.update(pin.id, fields)
    : await entities.VendorPin.create({ ...fields, vendor_account_id: account.id, is_active: true });
  return ok({ pin: saved });
}

function movedTooFar(stop, lat, lng) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat - stop.checkin_latitude) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(stop.checkin_latitude * rad) * Math.sin((lng - stop.checkin_longitude) * rad / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(a)) > 106.69;
}

async function saveStop(entities, account, pin, stops, body, user, now) {
  const current = stops.find(stop => stop.vendor_pin_id === pin.id && active(stop, now));
  if (body.action !== 'start' && (!current || current.id !== body.checkInId)) return fail('This stop has changed. Refresh your dashboard.', 409);
  if (['ended', 'paused'].includes(body.action)) {
    await entities.VendorPinCheckIn.update(current.id, { status: body.action });
    return ok({ success: true });
  }
  if (pin.is_active === false || !isPublicVendor(account)) return fail('Publish your business profile and activate the pin first.', 403);
  if (body.action === 'start' && current) return fail('This truck already has a check-in. Refresh to manage it.', 409);
  const tier = account.vendor_tier || 'free';
  const values = body.action === 'live' ? current : body.values || {};
  const lat = values.checkin_latitude, lng = values.checkin_longitude;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return fail('Select a valid map location.');
  if (current && movedTooFar(current, lat, lng)) return fail('End this check-in before moving to another stop.');
  const start = current ? Date.parse(current.checkin_start_time) : now;
  // A relative duration starts at confirmation on the server, independent of device clock drift.
  const relative = !current && [1, 2, 3, 4].includes(values.durationHours);
  const end = relative ? start + values.durationHours * 3600000 : Date.parse(values.checkin_end_time);
  const error = checkInError(tier, stops, now, start, end, Boolean(current));
  if (error) return fail(error, 409);
  const payload = {
    vendor_account_id: account.id, vendor_pin_id: pin.id,
    checked_in_by_email: current?.checked_in_by_email || user.email || '',
    checkin_latitude: lat, checkin_longitude: lng,
    checkin_display_address: String(values.checkin_display_address || '').trim().slice(0, 250),
    checkin_start_time: new Date(start).toISOString(), checkin_end_time: new Date(end).toISOString(),
    pin_animation: tier === 'growth' && ['pulse', 'bounce'].includes(values.pin_animation) ? values.pin_animation : 'none',
    status: body.action === 'edit' ? current.status : 'live',
  };
  if (body.action !== 'live') {
    const style = !['free', 'starter'].includes(tier) && body.iconStyle === 'truck_logo' ? 'truck_logo' : 'default';
    if (style !== pin.pin_icon_style) await entities.VendorPin.update(pin.id, { pin_icon_style: style });
  }
  const saved = current ? await entities.VendorPinCheckIn.update(current.id, payload) : await entities.VendorPinCheckIn.create(payload);
  return ok({ checkIn: saved });
}

async function handle(client, body, user) {
  const entities = client.asServiceRole.entities;
  if (body.action === 'assigned') return listAssigned(entities, user);
  if (!body.accountId || typeof body.accountId !== 'string') return fail('Choose a vendor account.');
  const [account] = await entities.VendorAccount.filter({ id: body.accountId });
  if (!account || account.is_active === false) return fail('Vendor unavailable.', 404);
  const owner = isVendorOwner(account, user) || ['admin', 'master', 'super_master'].includes(user.role);
  const links = !owner && user.email ? await entities.VendorAuthorizedUser.filter({
    authorized_email: user.email.toLowerCase(), vendor_account_id: account.id,
  }) : [];
  const assignment = links.find(link => validAssignment(link, account));
  if (!owner && !assignment) return fail('This account is unavailable.', 403);
  const query = { vendor_account_id: account.id };
  const readPins = async () => {
    const [pins, stops] = await Promise.all([
      entities.VendorPin.filter(query, '-created_date', 500),
      entities.VendorPinCheckIn.filter(query, '-created_date', 500),
    ]);
    return { pins, stops };
  };
  if (body.action === 'list') {
    const { pins, stops } = await readPins();
    const profile = select(account, ['id', 'vendor_tier', 'business_name', 'business_logo', 'vendor_profile_public']);
    profile.vendor_profile_public = isPublicVendor(account);
    if (owner) return ok({ account: profile, pins, checkIns: stops });
    const assigned = new Set(assignment.assigned_pin_ids || []);
    return ok({ account: profile, pins: pins.filter(p => assigned.has(p.id)), checkIns: stops.filter(s => assigned.has(s.vendor_pin_id)) });
  }
  const pinAction = ['savePin', 'schedule'].includes(body.action);
  if (!pinAction && !['start', 'edit', 'live', 'paused', 'ended'].includes(body.action)) return fail('Unknown pin operation.');
  if (!owner && (pinAction || !assignment.assigned_pin_ids?.includes(body.pinId))) return fail('This pin is unavailable.', 403);

  // Serialize changes across all pins on this account, including simultaneous first check-ins.
  const token = crypto.randomUUID();
  const lease = await entities.VendorAccount.updateMany({
    id: account.id, $or: [{ pin_lock_until: { $exists: false } }, { pin_lock_until: null }, { pin_lock_until: { $lte: new Date().toISOString() } }],
  }, { $set: { pin_lock_until: new Date(Date.now() + 60000).toISOString(), pin_lock_token: token } });
  if (lease.updated !== 1) return fail('Another change is in progress. Refresh and try again.', 409);
  try {
    const { pins, stops } = await readPins();
    const pin = pins.find(item => item.id === body.pinId);
    if (!pin && (body.action !== 'savePin' || body.pinId)) return fail('Pin unavailable.', 404);
    if (pinAction) return await savePin(entities, account, pins, pin, body, stops, Date.now());
    return await saveStop(entities, account, pin, stops, body, user, Date.now());
  } finally {
    await entities.VendorAccount.updateMany({ id: account.id, pin_lock_token: token },
      { $unset: { pin_lock_until: '', pin_lock_token: '' } }).catch(() => console.warn('Pin lock will expire automatically.'));
  }
}

export default async function(req) {
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me();
    if (!user?.id) return fail('Sign in to manage your pins.', 401);
    return await handle(client, await req.json(), user);
  } catch {
    return fail('Could not save or load your pins. Refresh and try again.', 500);
  }
}
