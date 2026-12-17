export const PUBLIC_REMINDER_STATUSES = ['active', 'scheduled', 'coming_soon', 'activated', 'activated_locked'];
const PAID_TIERS = new Set(['basic', 'featured', 'premium', 'marquee']);
const OPEN_WINDOW_MINUTES = 10;

// A service-role query also sees nonpublic and demo listings. Neither nearby
// digests nor saved-listing reminders should expose those records to shoppers.
export function isPublicReminderListing(listing, now = new Date()) {
  if (!listing?.id || !['yard_sale', 'neighborhood_sale', 'event'].includes(listing.listingType)) return false;
  if (!PUBLIC_REMINDER_STATUSES.includes(listing.status) || listing.is_demo_listing ||
      String(listing.title || '').startsWith('AD DEMO —')) return false;
  if (!Number.isFinite(listing.lat) || Math.abs(listing.lat) > 90 ||
      !Number.isFinite(listing.lng) || Math.abs(listing.lng) > 180) return false;
  if (['pending_seller_approval', 'assisted_declined', 'assisted_expired'].includes(listing.assisted_status)) return false;
  if (['pending_activation', 'expired', 'downgraded', 'canceled', 'cancelled'].includes(listing.event_state)) return false;
  if (listing.cancelled_at || listing.canceled_at || listing.removed_at || listing.deleted_at || listing.expired_at) return false;
  if (/ended early|cancel+ed by owner|owner_cancel+ed|seller ended/i.test(listing.statusReason || listing.status_reason || '')) return false;
  if (listing.endDateTime && !(Date.parse(listing.endDateTime) > now.getTime())) return false;
  // Match the public map's payment gate, including waived admin listings.
  if (listing.listingType !== 'event' && PAID_TIERS.has(listing.tier) && listing.payment_status &&
      !['paid', 'skipped_admin_promo', 'waived'].includes(listing.payment_status)) return false;
  return true;
}

const formatters = new Map();
function localParts(date, timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(timeZone, new Intl.DateTimeFormat('en-US', {
      timeZone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
    }));
  }
  const p = Object.fromEntries(formatters.get(timeZone).formatToParts(date).map(({type,value}) => [type,value]));
  return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute };
}

function minutes(time) {
  const match = String(time || '').match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}

export function currentOpening(listing, now) {
  if (!isPublicReminderListing(listing, now)) return null;
  const timeZone = listing.timeZoneId || 'America/Los_Angeles';
  try {
    const local = localParts(now, timeZone);
    const start = listing.startDateTime && localParts(new Date(listing.startDateTime), timeZone);
    if (listing.earlyVisibilityDates?.includes(local.date)) return null;
    if (listing.activeDates?.length) {
      if (!listing.activeDates.includes(local.date)) return null;
    } else {
      const first = listing.selectedRangeStartDate || start?.date;
      const last = listing.selectedRangeEndDate || (listing.endDateTime && localParts(new Date(listing.endDateTime), timeZone).date) || first;
      if (!first || local.date < first || local.date > last) return null;
    }
    const openTime = listing.openTime || (start?.date === local.date && start.time);
    const elapsed = minutes(local.time) - minutes(openTime);
    if (!(elapsed >= 0 && elapsed <= OPEN_WINDOW_MINUTES)) return null;
    if (listing.closeTime && minutes(listing.closeTime) > minutes(openTime) &&
        minutes(local.time) >= minutes(listing.closeTime)) return null;
    return {localDate:local.date, openTime, timeZoneId:timeZone};
  } catch {
    // One malformed listing must not interrupt reminders for all other sellers.
    return null;
  }
}

export async function isCurrentSavedOpening(entities, notification, userId, now = new Date()) {
  const id = notification.related_entity_id;
  if (!id || notification.related_entity_type !== 'listing' || !userId) return false;
  const [[listing], [saved]] = await Promise.all([
    entities.Listing.filter({id}, '-created_date', 1),
    entities.SavedListing.filter({listing_id:id, user_id:userId, created_by_id:userId}, '-created_date', 1),
  ]);
  if (!saved || !listing || listing.ownerUserId === userId) return false;
  const current = currentOpening(listing, now);
  return !!current && current.localDate === notification.metadata?.active_date &&
    current.openTime === notification.metadata?.open_time;
}
