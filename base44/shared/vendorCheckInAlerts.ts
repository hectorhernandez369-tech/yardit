import { isPublicVendor } from './vendorAccess.ts';
import { getSavedVendorAlertArea, getVerifiedVendorAlertHome, isVendorFollow } from './vendorAlertArea.ts';

function validPoint(lat, lng) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
}

export function isCurrentPublicCheckIn(checkIn, timestamp) {
  return !!checkIn && checkIn.status === 'live' && !!checkIn.vendor_pin_id && !!checkIn.vendor_account_id
    && Date.parse(checkIn.checkin_start_time) <= timestamp && Date.parse(checkIn.checkin_end_time) > timestamp
    && validPoint(checkIn.checkin_latitude, checkIn.checkin_longitude);
}

export function liveCheckInWindow(timestamp) {
  const now = new Date(timestamp).toISOString();
  return { status: 'live', checkin_start_time: { $lte: now }, checkin_end_time: { $gt: now } };
}

export async function getPublicAlertStop(entities, checkInId) {
  if (typeof checkInId !== 'string' || !checkInId) return null;
  const [checkIn] = await entities.VendorPinCheckIn.filter({ id: checkInId }, '-created_date', 1);
  const timestamp = Date.now();
  if (!isCurrentPublicCheckIn(checkIn, timestamp)) return null;

  const [[pin], [vendor], [latest]] = await Promise.all([
    entities.VendorPin.filter({ id: checkIn.vendor_pin_id, vendor_account_id: checkIn.vendor_account_id }, '-created_date', 1),
    entities.VendorAccount.filter({ id: checkIn.vendor_account_id }, '-created_date', 1),
    entities.VendorPinCheckIn.filter({
      vendor_pin_id: checkIn.vendor_pin_id, vendor_account_id: checkIn.vendor_account_id, ...liveCheckInWindow(timestamp),
    }, '-created_date', 1),
  ]);
  if (!pin || !isPublicVendor(vendor) || pin.is_active === false || latest?.id !== checkInId) return null;
  return { checkIn, pin, vendor };
}

function nearbyDistance(stop, area, radius) {
  if (!area || !Number.isFinite(radius) || radius <= 0) return null;
  const radians = Math.PI / 180;
  const lat = stop.checkin_latitude;
  const longitudeGap = (stop.checkin_longitude - area.area_longitude) * radians;
  const latitudeGap = (lat - area.area_latitude) * radians;
  const a = Math.sin(latitudeGap / 2) ** 2 + Math.cos(lat * radians) * Math.cos(area.area_latitude * radians) * Math.sin(longitudeGap / 2) ** 2;
  const miles = 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
  return miles <= radius ? miles : null;
}

export function matchingVendorAlert(stop, user, follow, globalPref) {
  if (!user?.id || user.id === stop.vendor.owner_user_id ||
      (user.email && user.email.toLowerCase() === stop.vendor.owner_email?.toLowerCase())) return null;
  const home = getVerifiedVendorAlertHome(user);
  if (follow?.subscription_enabled === true && isVendorFollow(follow)) {
    const hasSavedCoordinates = follow.area_latitude != null || follow.area_longitude != null;
    const area = hasSavedCoordinates ? getSavedVendorAlertArea(follow) : home;
    const distance = nearbyDistance(stop.checkIn, area, follow.radius_miles ?? 2);
    if (distance !== null) return { type: 'vendor_subscription', distance };
  }
  if (globalPref?.vendor_near_me_push_enabled === true) {
    const distance = nearbyDistance(stop.checkIn, home, globalPref.vendor_near_me_radius_miles ?? 2);
    if (distance !== null) return { type: 'vendor_checkin', distance };
  }
  return null;
}

export function vendorStopPath(stop) {
  return '/?' + new URLSearchParams({ vendorPin: stop.pin.id, vendorCheckIn: stop.checkIn.id });
}

export function vendorAlertContent(stop, match) {
  const location = stop.checkIn.checkin_display_address || stop.pin.pin_name;
  return {
    title: `${stop.vendor.vendor_display_name || stop.vendor.business_name || 'A vendor'} just checked in`,
    message: `${location ? location + ' · ' : ''}${match.distance.toFixed(1)} miles from your saved area. Tap to see the pin.`,
    deep_link: vendorStopPath(stop),
  };
}

// Use the cursor API only on app entities. Built-in User supports the ID-batch filter below instead.
export async function allMatching(entity, query) {
  const rows = [];
  let cursor;
  do {
    const page = await entity.filter(query, { limit: 200, cursor });
    rows.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor);
  return rows;
}
