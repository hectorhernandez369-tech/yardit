export function isVendorOwner(account, user) {
  if (!user?.id || !account) return false;
  const email = user.email?.trim().toLowerCase();
  return account.owner_user_id === user.id || Boolean(email &&
    [account.owner_email, account.owner_user_id].some(value => value?.toLowerCase() === email));
}

export function isInvited(user, raw) {
  if (!user?.id || !raw) return false;
  let values;
  try {
    const parsed = JSON.parse(raw);
    values = Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    values = String(raw).split(/[,\r\n]+/);
  }
  return values.some(entry => {
    const value = String(entry || '').trim().toLowerCase();
    return value && (value === user.id.toLowerCase() || value === user.email?.toLowerCase());
  });
}

export function isFreeVendor(account) {
  return Boolean(account) && (account.vendor_tier || 'free') === 'free' &&
    !['league', 'league_team', 'team', 'tournament_organizer', 'event_organizer'].includes(account.organization_type);
}

// Older, previously published accounts have no visibility flag.
export const publicVendorFilter = {
  is_active: { $ne: false },
  is_demo_vendor: { $ne: true },
  is_internal_admin_vendor: { $ne: true },
  vendor_profile_public: { $ne: false },
  // Legacy QA fixture, which predates the demo flag.
  id: { $ne: '6a4d80b42c3b481e05540956' },
};

export function isPublicVendor(account) {
  return Boolean(account) && Object.entries(publicVendorFilter)
    .every(([field, rule]) => account[field] !== rule.$ne);
}

export function publicLocation(account) {
  return [account.business_city, account.business_state].filter(Boolean).join(', ');
}

const zone = 'America/Los_Angeles';
const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });

export function vendorDay(time) {
  return localDate.format(new Date(time));
}

export function checkInError(tier, stops, now, start, end, existing = false) {
  if (!Number.isFinite(end) || end <= now || !Number.isFinite(start) || start > now) return 'Choose a future closing time.';
  if (tier !== 'free' && tier !== 'starter') return '';
  if (!existing) {
    const day = vendorDay(now);
    if (![5, 6, 0].includes(new Date(day + 'T12:00:00Z').getUTCDay())) {
      return 'Check in Friday through Sunday, Pacific time.';
    }
    if (stops.some(stop => Number.isFinite(Date.parse(stop.checkin_start_time)) && vendorDay(stop.checkin_start_time) === day)) {
      return 'Today’s check-in has already been used. Resume a paused stop or try another day.';
    }
  }
  if (tier === 'free' && end - start > 4 * 3600000) return 'Free check-ins end within four hours of the original start.';
  return '';
}

export function acceptsApplications(event, now = Date.now()) {
  return !!event && event.open_to_vendors === true &&
    ['published', 'active'].includes(event.status) &&
    !['cancelled', 'canceled', 'ended', 'hidden', 'expired', 'draft', 'pending_payment'].includes(event.visibility_status) &&
    Date.parse(event.endDateTime) > now;
}
