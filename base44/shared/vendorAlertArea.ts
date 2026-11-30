// Stored alert areas belong to the shopper. Never include them in a public vendor response.
export function getSavedVendorAlertArea(source) {
  const lat = source?.area_latitude;
  const lng = source?.area_longitude;
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) return null;
  const label = typeof source.area_label === 'string' ? source.area_label.trim().slice(0, 120) : '';
  return { area_latitude: lat, area_longitude: lng, area_label: label || 'Saved area' };
}

export function getVerifiedVendorAlertHome(user) {
  if (!user) return null;
  const data = user.data || {};
  const verified = user.primary_address_verified === true || data.primary_address_verified === true
    || user.address_verified === true || data.address_verified === true
    || (user.address_confirmation_status || data.address_confirmation_status) === 'confirmed';
  if (!verified) return null;
  return getSavedVendorAlertArea({
    area_latitude: user.primary_latitude ?? data.primary_latitude ?? user.address_lat ?? data.address_lat ?? user.latitude ?? data.latitude,
    area_longitude: user.primary_longitude ?? data.primary_longitude ?? user.address_lng ?? data.address_lng ?? user.longitude ?? data.longitude,
    area_label: 'Home',
  });
}

export function isVendorFollow(row) {
  return row?.is_following === true || (row?.is_following == null && row?.subscription_enabled === true);
}

// Old clients could create several rows for the same business. Honor the most recent
// explicit choice, then prefer the active legacy opt-in. The record ID breaks ties.
export function preferredVendorFollow(rows) {
  return [...rows].sort((a, b) =>
    String(b.preferences_updated_at || '').localeCompare(String(a.preferences_updated_at || ''))
    || Number(b.is_following != null) - Number(a.is_following != null)
    || Number(b.subscription_enabled === true) - Number(a.subscription_enabled === true)
    || String(b.id).localeCompare(String(a.id))
  )[0];
}
