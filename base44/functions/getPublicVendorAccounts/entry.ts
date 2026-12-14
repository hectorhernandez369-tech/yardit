import { isPublicVendor, publicLocation, isVendorOwner } from '../../shared/vendorAccess.ts';
import { isCurrentPublicCheckIn, liveCheckInWindow } from '../../shared/vendorCheckInAlerts.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';

function resolvePublicContactVisibility(accountVisibility = 'hide', eventVisibility = 'inherit') {
  const eventValue = String(eventVisibility || 'inherit').toLowerCase();
  if (eventValue === 'show') return true;
  if (eventValue === 'hide') return false;
  return String(accountVisibility || 'hide').toLowerCase() === 'show';
}

function sanitizeAccount(account, event = null) {
  const contactVisible = resolvePublicContactVisibility(account?.public_contact_visibility, event?.public_contact_visibility);
  return {
    id: account.id,
    business_name: account.business_name || '',
    vendor_display_name: account.vendor_display_name || account.business_name || '',
    business_logo: account.business_logo || '',
    logo_url: account.business_logo || '',
    business_category: account.business_category || '',
    vendor_slug: account.vendor_slug || '',
    description: account.description || '',
    location: publicLocation(account),
    hero_background_color: account.hero_background_color || '#FFFFFF',
    featured_photo_url: account.featured_photo_url || '',
    photo_urls: account.photo_urls || [],
    facebook_url: account.facebook_url || '',
    instagram_url: account.instagram_url || '',
    tiktok_url: account.tiktok_url || '',
    vendor_tier: account.vendor_tier || 'free',
    is_active: account.is_active !== false,
    is_verified_vendor: !!account.is_verified_vendor,
    public_contact_visibility: account.public_contact_visibility || 'hide',
    public_contact_visible: contactVisible,
    phone: contactVisible ? account.business_phone || account.phone || '' : '',
    business_phone: contactVisible ? account.business_phone || account.phone || '' : '',
    email: contactVisible ? account.email || '' : '',
    website: contactVisible ? account.website || '' : '',
  };
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const accountIds = new Set(Array.isArray(body.accountIds) ? body.accountIds.filter((id) => typeof id === 'string' && id.length > 0) : []);
    if (typeof body.accountId === 'string' && body.accountId) accountIds.add(body.accountId);

    let event = null;
    if (body.eventId) {
      const events = await base44.asServiceRole.entities.VendorEvent.filter({ id: body.eventId }, '-created_date', 1);
      event = events[0] || null;
      if (event?.organizer_business_id) accountIds.add(event.organizer_business_id);
    }

    let accounts = [];
    if (body.vendorSlug) {
      accounts = await base44.asServiceRole.entities.VendorAccount.filter({ vendor_slug: body.vendorSlug }, '-created_date', 1);
    } else if (accountIds.size > 0) {
      accounts = await base44.asServiceRole.entities.VendorAccount.filter({
        id: { $in: Array.from(accountIds) },
      }, '-updated_date', Math.min(accountIds.size, 500));
    }

    const sanitized = accounts
      .filter(isPublicVendor)
      .map((account) => sanitizeAccount(account, event && account.id === event.organizer_business_id ? event : null));

    const account = sanitized[0] || null;
    if (body.includeStops !== true || !account) return Response.json({ account, accounts: sanitized });

    const entities = base44.asServiceRole.entities;
    const now = Date.now();
    const [rawPins, stops, user] = await Promise.all([
      entities.VendorPin.filter({ vendor_account_id: account.id, is_active: { $ne: false } }),
      entities.VendorPinCheckIn.filter({ vendor_account_id: account.id, ...liveCheckInWindow(now) }, '-created_date'),
      base44.auth.me().catch(() => null),
    ]);
    const seen = new Set();
    const checkIns = [];
    for (const stop of stops) {
      if (!isCurrentPublicCheckIn(stop, now) || seen.has(stop.vendor_pin_id)) continue;
      if (!rawPins.some(pin => pin.id === stop.vendor_pin_id)) continue;
      seen.add(stop.vendor_pin_id);
      const { id, vendor_pin_id, vendor_account_id, checkin_start_time, checkin_end_time, status,
        checkin_display_address, checkin_latitude, checkin_longitude, pin_animation } = stop;
      checkIns.push({ id, vendor_pin_id, vendor_account_id, checkin_start_time, checkin_end_time, status,
        checkin_display_address, checkin_latitude, checkin_longitude, pin_animation });
    }
    const pins = rawPins.filter(pin => seen.has(pin.id)).map(
      ({ id, vendor_account_id, pin_name, pin_logo_url, pin_icon_url, pin_icon_style, description }) =>
        ({ id, vendor_account_id, pin_name, pin_logo_url, pin_icon_url, pin_icon_style, description })
    );
    account.is_owner = isVendorOwner(accounts.find(row => row.id === account.id), user);
    return Response.json({ account, pins, checkIns }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return Response.json({ error: 'Could not load this business.' }, { status: 500 });
  }
});