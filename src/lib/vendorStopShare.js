import tzLookup from 'tz-lookup';
import { getVendorDisplayName } from './vendorAccountIdentity.js';

const cleanText = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const hasId = value => typeof value === 'string' && value.trim().length > 0;
const isCoordinate = (value, limit) => Number.isFinite(value) && Math.abs(value) <= limit;

function stopTimes(checkIn) {
  if (!isCoordinate(checkIn?.checkin_latitude, 90) || !isCoordinate(checkIn?.checkin_longitude, 180)) return null;
  // Check-in timestamps must identify an instant, independently of the viewer's clock zone.
  const zonedTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i;
  if (!zonedTimestamp.test(checkIn.checkin_start_time) || !zonedTimestamp.test(checkIn.checkin_end_time)) return null;
  const start = new Date(checkIn.checkin_start_time);
  const end = new Date(checkIn.checkin_end_time);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start >= end) return null;
  return { start, end, timeZone: tzLookup(checkIn.checkin_latitude, checkIn.checkin_longitude) };
}

function formatHours({ start, end, timeZone }) {
  const date = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const clock = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true });
  const zone = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' });
  const zoneName = instant => zone.formatToParts(instant).find(part => part.type === 'timeZoneName').value;
  const startDate = date.format(start);
  const endDate = date.format(end);
  const startZone = zoneName(start);
  const endZone = zoneName(end);
  const startTime = `${clock.format(start)}${startZone !== endZone ? ` ${startZone}` : ''}`;
  const endTime = `${clock.format(end)} ${endZone}`;
  return startDate === endDate
    ? `${startDate} · ${startTime}–${endTime}`
    : `${startDate} · ${startTime} – ${endDate} · ${endTime}`;
}

export function formatVendorStopHours(checkIn) {
  const times = stopTimes(checkIn);
  return times ? formatHours(times) : '';
}

export function isCurrentVendorStop({ pin, account, checkIn, now = new Date() } = {}) {
  if (!hasId(pin?.id) || !hasId(account?.id) || !hasId(checkIn?.id)) return false;
  if (pin.is_active === false || account.is_active === false || checkIn.status !== 'live') return false;
  if (pin.vendor_account_id !== account.id || checkIn.vendor_account_id !== account.id || checkIn.vendor_pin_id !== pin.id) return false;
  const times = stopTimes(checkIn);
  const nowTime = now instanceof Date ? now.getTime() : NaN;
  return !!times && Number.isFinite(nowTime) && times.start.getTime() <= nowTime && times.end.getTime() > nowTime;
}

export function buildVendorStopShare({ pin, account, checkIn, origin, now = new Date() } = {}) {
  if (!isCurrentVendorStop({ pin, account, checkIn, now })) return null;
  const times = stopTimes(checkIn);
  let url;
  try {
    url = new URL('/', origin);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol)) return null;
  url.searchParams.set('vendorPin', pin.id);
  url.searchParams.set('vendorCheckIn', checkIn.id);
  const mapUrl = url.href;
  url.pathname = '/functions/shareVendorStop';
  const name = cleanText(getVendorDisplayName(account)) || cleanText(account.business_name) || cleanText(pin.pin_name) || 'This vendor';
  const pinName = cleanText(pin.pin_name);
  const address = cleanText(checkIn.checkin_display_address) || 'Location on map';
  const hours = formatHours(times);
  const title = `${name} — Here now!`;
  const text = [title, pinName && pinName.toLocaleLowerCase('en-US') !== name.toLocaleLowerCase('en-US') ? pinName : '',
    `Hours: ${hours}`, `Location: ${address}`, 'View this stop on Yardit.'].filter(Boolean).join('\n');
  return { title, text, url: url.href, mapUrl, name, pinName, address, hours, timeZone: times.timeZone, endsAt: times.end.toISOString() };
}
