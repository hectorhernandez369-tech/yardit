import { isPublicVendor, publicLocation, isFreeVendor } from '../../shared/vendorAccess.ts';
import { isCurrentPublicCheckIn, liveCheckInWindow } from '../../shared/vendorCheckInAlerts.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import tzLookup from 'npm:tz-lookup@6.1.25';
import { isDeveloperListing } from '../../shared/developerAccess.ts';
import { isPreSpreeListing, PRE_SPREE_CAMPAIGN } from '../../shared/preSpreeRules.ts';

const PUBLIC_LISTING_STATUSES = new Set(['active', 'scheduled', 'coming_soon', 'activated', 'activated_locked']);
const HIDDEN_STATUSES = new Set(['draft', 'hidden', 'under_review', 'suspended', 'completed', 'expired', 'closed', 'cancelled', 'canceled', 'deleted', 'removed', 'payment_pending', 'pending_payment']);
const PUBLIC_PAYMENT_OK = new Set(['paid', 'skipped_admin_promo', 'waived']);
const PUBLIC_PAYMENT_BLOCKED = new Set(['pending', 'failed', 'unpaid', 'none', 'canceled', 'cancelled', 'requires_payment_method', 'requires_payment_action']);
const PAID_TIERS = new Set(['basic', 'featured', 'premium', 'marquee']);

function pick(source, keys) {
  const out = {};
  for (const key of keys) {
    if (source?.[key] !== undefined) out[key] = source[key];
  }
  return out;
}

function isValidCoordinate(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function hasPublicPayment(listing) {
  if (listing?.pre_spree_campaign === PRE_SPREE_CAMPAIGN && !isPreSpreeListing(listing)) return false;
  if (listing?.listingType === 'event') return true;
  const tier = listing?.tier;
  if (!PAID_TIERS.has(tier)) return true;
  const status = String(listing?.payment_status || '').toLowerCase();
  if (PUBLIC_PAYMENT_OK.has(status)) return true;
  if (PUBLIC_PAYMENT_BLOCKED.has(status)) return false;
  if (listing?.payment_intent_status === 'captured') return true;
  return !status;
}

function isPublicListing(listing, now) {
  if (!listing) return false;
  if (!isValidCoordinate(listing.lat) || !isValidCoordinate(listing.lng)) return false;
  if (HIDDEN_STATUSES.has(listing.status)) return false;
  if (!PUBLIC_LISTING_STATUSES.has(listing.status) && listing.activation_status !== 'active' && listing.event_state !== 'active' && listing.event_state !== 'coming_soon') return false;
  if (!hasPublicPayment(listing)) return false;
  if (listing.endDateTime) {
    const end = new Date(listing.endDateTime);
    if (!Number.isNaN(end.getTime()) && now > end) return false;
  }
  return true;
}

function localYmd(date, location) {
  const { latitude, longitude } = location;
  const hasCoordinates = isValidCoordinate(latitude) && Math.abs(latitude) <= 90
    && isValidCoordinate(longitude) && Math.abs(longitude) <= 180;
  // Use the event's location, never the server's or visitor's clock zone.
  const timeZone = hasCoordinates ? tzLookup(latitude, longitude) : 'America/Los_Angeles';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isPublicHalloweenLocation(location, now) {
  if (!location || location.type !== 'halloween_candy' || location.status !== 'active') return false;
  const teaserUntil = location.teaser_until ? new Date(location.teaser_until) : null;
  if (teaserUntil && !Number.isNaN(teaserUntil.getTime()) && now <= teaserUntil) return true;
  const today = localYmd(now, location);
  const currentYear = today.slice(0, 4);
  if (today >= `${currentYear}-11-01`) return false;
  const start = location.halloween_start_date || location.start_date_time?.slice?.(0, 10) || '';
  const end = location.halloween_end_date || location.end_date_time?.slice?.(0, 10) || location.expires_at?.slice?.(0, 10) || '';
  const seasonYear = String(start || end).slice(0, 4);
  if (seasonYear && seasonYear !== currentYear) return false;
  if (today < `${currentYear}-09-01`) return false;
  if (end && today > end) return false;
  return true;
}

function canSeeAdDemo(record, currentUser) {
  const isAdDemo = record?.is_demo_listing === true || String(record?.title || record?.display_title || '').startsWith('AD DEMO —');
  if (!isAdDemo) return true;
  const ownerId = record?.ownerUserId || record?.owner_user_id;
  return !!currentUser?.id && String(ownerId) === String(currentUser.id);
}

function isActivePromo(promo) {
  if (!promo?.promo_door_enabled || promo?.status !== 'active') return false;
  const hasDoorPosition = isValidCoordinate(promo.promo_door_lat) && isValidCoordinate(promo.promo_door_lng);
  const hasRadiusPosition = promo.geographic_limit_type === 'radius' && isValidCoordinate(promo.geo_center_lat) && isValidCoordinate(promo.geo_center_lng);
  return hasDoorPosition || hasRadiusPosition;
}

function isPublicVendorEvent(event, now) {
  if (!event || ['cancelled', 'canceled', 'ended', 'expired'].includes(event.status)) return false;
  if (!isValidCoordinate(event.latitude) || !isValidCoordinate(event.longitude)) return false;
  if (!['published', 'active'].includes(event.status) && !['coming_soon', 'active'].includes(event.visibility_status)) return false;
  if (event.endDateTime) {
    const end = new Date(event.endDateTime);
    if (!Number.isNaN(end.getTime()) && now > end) return false;
  }
  return true;
}

function isLiveVendorCheckIn(checkIn, now) {
  return isCurrentPublicCheckIn(checkIn, now.getTime());
}

function resolvePublicContactVisibility(accountVisibility = 'hide', eventVisibility = 'inherit') {
  const eventValue = String(eventVisibility || 'inherit').toLowerCase();
  if (eventValue === 'show') return true;
  if (eventValue === 'hide') return false;
  return String(accountVisibility || 'hide').toLowerCase() === 'show';
}

function publicContact(account, event = null) {
  const visible = resolvePublicContactVisibility(account?.public_contact_visibility, event?.public_contact_visibility);
  return {
    public_contact_visible: visible,
    phone: visible ? account?.business_phone || account?.phone || '' : '',
    email: visible ? account?.email || '' : '',
    website: visible ? account?.website || '' : '',
  };
}

const listingFields = [
  'ownerUserId', 'pre_spree_campaign', 'pre_spree_published_at', 'payment_status',
  'id', 'listingNumber', 'listingType', 'title', 'description', 'event_name', 'event_description', 'event_category', 'event_icon', 'event_logo_url', 'event_tier', 'event_photos', 'event_add_ons', 'event_animation', 'event_flyer_url', 'specialty_marquee_enabled', 'specialty_marquee_color', 'specialty_marquee_font', 'specialty_marquee_headline', 'marquee_flyer_url', 'marquee_background_url', 'marquee_schedule_slots', 'display_address', 'address_text', 'addressText', 'city', 'state', 'zip', 'lat', 'lng', 'timeZoneId', 'tier', 'status', 'event_state', 'photoUrls', 'category', 'categories', 'collectible_type', 'selectedRangeStartDate', 'selectedRangeEndDate', 'openTime', 'closeTime', 'early_visibility_enabled', 'early_visibility_days', 'visibility_start_date', 'earlyVisibilityDays', 'activeDates', 'earlyVisibilityDates', 'startDateTime', 'endDateTime', 'validatedDistance', 'spanFeet', 'homeCount', 'neighborhood_sale_id', 'neighborhood_join_status', 'participant_origin', 'activation_status', 'is_demo_listing', 'event_center_lat', 'event_center_lng', 'organizer_participation'
];

function pickPublicListing(listing) {
  const result = pick(listing, listingFields);
  if (!isDeveloperListing(listing)) return result;
  return {
    ...result,
    developer_schedule_override: true,
    ...pick(listing, ['event_add_ons', 'event_animation', 'event_flyer_url', 'event_photo_gallery_count', 'coming_soon_package', 'coming_soon_start_date', 'event_start_date', 'event_end_date', 'event_start_time', 'event_end_time']),
  };
}

const promoFields = ['id', 'code', 'title', 'status', 'promo_door_enabled', 'promo_door_lat', 'promo_door_lng', 'geographic_limit_type', 'geo_center_lat', 'geo_center_lng', 'promo_icon_logo_url', 'promo_icon_size_px', 'promo_icon_glow_enabled', 'promo_icon_animation', 'promo_min_zoom', 'promo_max_zoom', 'geo_display_label', 'default_discount_percent', 'starts_at', 'expires_at', 'applies_to_tiers'];
const vendorEventFields = ['id', 'organizer_business_id', 'organizer_business_name', 'organizer_logo', 'title', 'description', 'category', 'event_type', 'status', 'visibility_status', 'public_contact_visibility', 'startDateTime', 'endDateTime', 'earlyVisibilityStartDateTime', 'display_address', 'latitude', 'longitude', 'timeZoneId', 'radius_feet', 'photos', 'flyer_url', 'logo', 'icon', 'coming_soon_start_date'];
const vendorAccountFields = ['id', 'business_name', 'vendor_display_name', 'business_logo', 'business_category', 'vendor_slug', 'description', 'facebook_url', 'instagram_url', 'tiktok_url', 'vendor_tier', 'is_active'];
const vendorPinFields = ['id', 'vendor_account_id', 'pin_name', 'pin_logo_url', 'pin_icon_url', 'pin_icon_style', 'description', 'is_active', 'scheduled_date', 'scheduled_start_time', 'scheduled_end_time', 'recurring_schedule', 'scheduled_location_label', 'scheduled_lat', 'scheduled_lng', 'schedule_status'];
const vendorCheckInFields = ['id', 'vendor_pin_id', 'vendor_account_id', 'checkin_latitude', 'checkin_longitude', 'checkin_display_address', 'checkin_start_time', 'checkin_end_time', 'pin_animation', 'status'];
const joinRequestFields = ['id', 'listingId', 'saleListingId', 'requesterUserId', 'status', 'removed_by_eo', 'removed_by_listing_owner', 'participant_origin_snapshot'];
const halloweenLocationFields = [
  'owner_user_id',
  'id', 'type', 'tier', 'title', 'display_title', 'street_address', 'city', 'state', 'zip_code', 'address',
  'latitude', 'longitude', 'description', 'start_date_time', 'end_date_time', 'viewing_start_time', 'viewing_end_time',
  'status', 'expires_at', 'photos', 'halloween_icon_key', 'halloween_spot_type', 'halloween_tags', 'halloween_featured_badge',
  'halloween_start_date', 'halloween_end_date', 'halloween_start_time', 'halloween_end_time', 'full_icon_activation_time',
  'custom_icon_url', 'teaser_until', 'halloween_demo_force_live', 'halloween_candy_available', 'halloween_walkthrough', 'halloween_lights', 'halloween_sound',
  'halloween_jump_scares', 'halloween_suggested_age', 'halloween_host_name', 'halloween_admission', 'halloween_parking_notes', 'halloween_activities', 'halloween_contributor_name', 'halloween_added_by_name'
];

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const currentUser = await base44.auth.me().catch(() => null);
    const now = new Date();
    const body = await req.json().catch(() => ({}));
    const listingId = typeof body?.listingId === 'string' ? body.listingId : '';
    const halloweenLocationId = typeof body?.halloweenLocationId === 'string' ? body.halloweenLocationId : '';

    // Holiday Lights are separate Location records; Halloween and assisted QR flows stay unchanged.
    // Public Christmas launch: server filters live seasonal records; changes to
    // homeowners' displays remain protected by manageChristmasListing.
    if (body.holidayLights === true || body.holidayLeaderboard === true || Object.prototype.hasOwnProperty.call(body, 'holidayLightId')) {
      const fields = ['id', 'owner_user_id', 'type', 'title', 'display_title', 'description', 'address', 'street_address', 'city', 'state', 'zip_code', 'latitude', 'longitude', 'start_date_time', 'end_date_time', 'viewing_start_time', 'viewing_end_time', 'display_active', 'status', 'photos', 'christmas_spot_type', 'christmas_tags', 'christmas_host_name', 'christmas_admission', 'christmas_parking_notes', 'christmas_activities', 'christmas_suggested_age', 'christmas_featured_badge', 'christmas_flyer_url', 'ratings_enabled', 'average_rating', 'ratings_count', 'holiday_score', 'christmas_points', 'five_star_votes'];
      const publicLight = (spot) => {
        const result = pick(spot, fields);
        result.ratings_enabled = spot.ratings_enabled === true;
        if (!result.ratings_enabled) {
          for (const field of ['average_rating','ratings_count','holiday_score','christmas_points','five_star_votes']) delete result[field];
        }
        return result;
      };
      const isPublicLight = (spot) => {
        if (!spot || spot.status !== 'active' || !isValidCoordinate(spot.latitude) || !isValidCoordinate(spot.longitude) || !canSeeAdDemo(spot, currentUser)) return false;
        const md = localYmd(now, spot).slice(5);
        return (md >= '11-01' || md <= '01-02') && (!spot.end_date_time || now <= new Date(spot.end_date_time));
      };
      if (Object.prototype.hasOwnProperty.call(body, 'holidayLightId')) {
        if (typeof body.holidayLightId !== 'string' || !/^[a-f0-9]{24}$/i.test(body.holidayLightId)) return Response.json({ location: null });
        const [spot] = await base44.asServiceRole.entities.Location.filter({ id: body.holidayLightId, type: 'holiday_lights' }, '-created_date', 1);
        const isOwner = currentUser?.id && spot?.owner_user_id === currentUser.id;
        return Response.json({ location: spot && (isPublicLight(spot) || isOwner || currentUser?.role === 'admin') ? publicLight(spot) : null });
      }
      const query = { type: 'holiday_lights', status: 'active', $or: [{ end_date_time: { $gte: now.toISOString() } }, { end_date_time: { $exists: false } }] };
      const bounds = body.bounds;
      if (bounds && [bounds.south, bounds.north, bounds.west, bounds.east].every(isValidCoordinate)) {
        query.latitude = { $gte: Math.max(-90, bounds.south), $lte: Math.min(90, bounds.north) };
        if (bounds.west <= bounds.east) query.longitude = { $gte: Math.max(-180, bounds.west), $lte: Math.min(180, bounds.east) };
      }
      // Base44 filter returns an array, not a cursor-page object. Avoid a broken map response.
      const locations = await base44.asServiceRole.entities.Location.filter(query, '-created_date', 500);
      const visible = (locations || []).filter(isPublicLight);
      if (body.holidayLeaderboard === true) {
        // Server-filtered public scores: never expose contact details or owner IDs.
        const leaderboardFields = ['id', 'display_title', 'title', 'zip_code', 'latitude', 'longitude',
          'christmas_spot_type', 'ratings_enabled', 'average_rating', 'ratings_count', 'christmas_points', 'five_star_votes',
          'status', 'display_active', 'type'];
        return Response.json({items: visible.filter(spot => spot.ratings_enabled === true).map(spot => pick(spot, leaderboardFields))});
      }
      return Response.json({ items: visible.map(publicLight), next_cursor: null, has_more: false });
    }

    // Resolve a stable public pin, never a historical check-in's coordinates.
    if (Object.prototype.hasOwnProperty.call(body, 'vendorPinId')) {
      const vendorPinId = body.vendorPinId;
      if (typeof vendorPinId !== 'string' || !/^[a-f0-9]{24}$/i.test(vendorPinId)) {
        return Response.json({ vendorPin: null });
      }
      const [pin] = await base44.asServiceRole.entities.VendorPin.filter({ id: vendorPinId }, '-created_date', 1);
      if (!pin || pin.is_active === false) return Response.json({ vendorPin: null });
      const [account] = await base44.asServiceRole.entities.VendorAccount.filter({ id: pin.vendor_account_id }, '-created_date', 1);
      if (!isPublicVendor(account)) return Response.json({ vendorPin: null });
      const [checkIn] = await base44.asServiceRole.entities.VendorPinCheckIn.filter({
        vendor_pin_id: pin.id,
        vendor_account_id: account.id,
        status: 'live',
        checkin_start_time: { $lte: now.toISOString() },
        checkin_end_time: { $gt: now.toISOString() },
      }, '-created_date', 1);
      // A share follows the pin. A check-in alert is valid only for the stop that triggered it.
      const matchesAlert = !Object.hasOwn(body, 'vendorCheckInId') || checkIn?.id === body.vendorCheckInId;
      if (!matchesAlert || !isLiveVendorCheckIn(checkIn, now)) return Response.json({ vendorPin: null });
      return Response.json({ vendorPin: {
        pin: pick(pin, ['id', 'vendor_account_id', 'pin_name', 'pin_logo_url', 'pin_icon_url', 'pin_icon_style', 'description', 'is_active']),
        account: { ...pick(account, vendorAccountFields), location: publicLocation(account), ...publicContact(account) },
        checkIn: pick(checkIn, vendorCheckInFields),
      } });
    }

    if (halloweenLocationId) {
      if (!/^[a-f0-9]{24}$/i.test(halloweenLocationId)) {
        return Response.json({ halloweenLocation: null });
      }
      const matches = await base44.asServiceRole.entities.Location.filter({ id: halloweenLocationId, type: 'halloween_candy' }, '-created_date', 1);
      const location = matches[0] || null;
      if (!isPublicHalloweenLocation(location, now) || !canSeeAdDemo(location, currentUser)) {
        return Response.json({ halloweenLocation: null });
      }
      return Response.json({ halloweenLocation: pick(location, halloweenLocationFields) });
    }

    if (listingId) {
      if (!/^[a-f0-9]{24}$/i.test(listingId)) {
        return Response.json({ listing: null });
      }
      const matches = await base44.asServiceRole.entities.Listing.filter({ id: listingId }, '-created_date', 1);
      const listing = matches[0] || null;
      if (!isPublicListing(listing, now) || !canSeeAdDemo(listing, currentUser)) {
        return Response.json({ listing: null });
      }
      return Response.json({ listing: pickPublicListing(listing) });
    }

    const entities = base44.asServiceRole.entities;
    const stops = await entities.VendorPinCheckIn.filter(liveCheckInWindow(now.getTime()), '-created_date', 500);
    const [accounts, pins] = await Promise.all([
      entities.VendorAccount.list('-updated_date', 1000),
      entities.VendorPin.list('-updated_date', 1000),
    ]);
    const visible = new Map(accounts.filter(isPublicVendor).map(account => [account.id, account]));
    const activePins = new Map(pins.filter(pin => pin.is_active !== false && visible.has(pin.vendor_account_id))
      .map(pin => [pin.id, pin]));
    const liveIds = new Set();
    const vendorCheckIns = stops.filter(stop => {
      if (!isLiveVendorCheckIn(stop, now) || activePins.get(stop.vendor_pin_id)?.vendor_account_id !== stop.vendor_account_id || liveIds.has(stop.vendor_pin_id)) return false;
      liveIds.add(stop.vendor_pin_id);
      return true;
    }).map(stop => pick(stop, vendorCheckInFields));
    const vendorPins = [...activePins.values()].filter(pin => liveIds.has(pin.id) ||
      (body.vendorsOnly && !isFreeVendor(visible.get(pin.vendor_account_id)) && pin.schedule_status === 'scheduled'))
      .map(pin => pick(pin, vendorPinFields));
    const accountIds = new Set(vendorPins.map(pin => pin.vendor_account_id));
    const vendorAccounts = [...visible.values()].filter(account => accountIds.has(account.id))
      .map(account => ({ ...pick(account, vendorAccountFields), location: publicLocation(account), ...publicContact(account) }));
    if (body.vendorsOnly) return Response.json({ vendorAccounts, vendorPins, vendorCheckIns });

    const [listingRows, halloweenRows, promoRows, vendorEventRows, scheduleRows, leagueEventRows, leagueGameRows, joinRequestRows] = await Promise.all([
      base44.asServiceRole.entities.Listing.list('-created_date', 500),
      base44.asServiceRole.entities.Location.filter({ type: 'halloween_candy', status: 'active' }, '-created_date', 500),
      base44.asServiceRole.entities.ResidentialPromoCode.list('-updated_date', 100),
      base44.asServiceRole.entities.VendorEvent.list('startDateTime', 200),
      base44.asServiceRole.entities.EventScheduleEntry.list('sort_order', 1000),
      base44.asServiceRole.entities.LeagueEventGame.list('display_order', 1000),
      base44.asServiceRole.entities.LeagueGame.list('sort_order', 1000),
      base44.asServiceRole.entities.JoinRequest.list('-created_date', 500),
    ]);

    const listings = listingRows.filter((listing) => isPublicListing(listing, now) && canSeeAdDemo(listing, currentUser)).map(pickPublicListing);
    const halloweenLocations = halloweenRows.filter((location) => isPublicHalloweenLocation(location, now) && canSeeAdDemo(location, currentUser)).map((location) => pick(location, halloweenLocationFields));
    const promoDiscoveryCodes = promoRows
      .filter((promo) => isActivePromo(promo))
      .map((promo) => ({ ...pick(promo, promoFields), status: 'active' }));
    const publicVendorEventRows = vendorEventRows.filter((event) => isPublicVendorEvent(event, now));
    const publicVendorEventIds = new Set(publicVendorEventRows.map((event) => event.id));
    const eventScheduleFields = ['id', 'event_id', 'spot_id', 'field_name', 'title', 'start_time', 'end_time', 'notes', 'date', 'sort_order'];
    const leagueEventFields = ['id', 'event_id', 'league_game_id', 'league_account_id', 'display_order', 'is_visible'];
    const leagueGameFields = ['id', 'vendor_account_id', 'league_name', 'season', 'division', 'age_group', 'game_title', 'home_team', 'away_team', 'game_date', 'start_time', 'end_time', 'field_name', 'location', 'status', 'home_score', 'away_score', 'period_label', 'period_number', 'clock_display', 'sort_order'];
    const eventScheduleEntries = scheduleRows.filter((entry) => publicVendorEventIds.has(entry?.event_id)).map((entry) => pick(entry, eventScheduleFields));
    const leagueEventLinks = leagueEventRows.filter((link) => link?.is_visible !== false && publicVendorEventIds.has(link?.event_id)).map((link) => pick(link, leagueEventFields));
    const linkedLeagueGameIds = new Set(leagueEventLinks.map((link) => link.league_game_id).filter(Boolean));
    const leagueGames = leagueGameRows.filter((game) => linkedLeagueGameIds.has(game?.id)).map((game) => pick(game, leagueGameFields));
    const vendorEvents = publicVendorEventRows.map((event) => pick(event, vendorEventFields));
    const publicListingIds = new Set(listings.map((listing) => listing.id));
    const joinRequests = joinRequestRows
      .filter((request) => request?.status === 'approved' && request?.removed_by_eo !== true && request?.removed_by_listing_owner !== true)
      .filter((request) => publicListingIds.has(request.listingId) && publicListingIds.has(request.saleListingId))
      .map((request) => pick(request, joinRequestFields));

    return Response.json({ listings, halloweenLocations, promoDiscoveryCodes, vendorEvents, eventScheduleEntries, leagueEventLinks, leagueGames, vendorAccounts, vendorPins, vendorCheckIns, joinRequests });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}