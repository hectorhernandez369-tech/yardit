import { checkInError } from "../../base44/shared/vendorAccess.ts";

export const HOUR = 3600000;
export const durationChoices = [1, 2, 3, 4];

// The widget may suggest a time. Only Yardit's signed-in account query selects pins.
export function readWidgetTime(params, now) {
  const hours = Number(params.get("hours"));
  if (params.has("endAt")) {
    const end = Number(params.get("endAt"));
    if (Number.isSafeInteger(end) && end > now && end - now <= 4 * HOUR) {
      return { hours: "custom", end };
    }
    return { hours: "custom", end: null };
  }
  return { hours: durationChoices.includes(hours) ? hours : 2, end: null };
}

export function localClock(time) {
  const date = new Date(time);
  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
}

// Resolve once when selected. Leaving a phone open past closing must not add a day.
export function nextClosingTime(value, now) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [h, m] = value.split(":").map(Number);
  const end = new Date(now);
  end.setHours(h, m, 0, 0);
  if (end.getTime() <= now) end.setDate(end.getDate() + 1);
  return localClock(end) === value ? end.getTime() : null;
}

export function quickOptions(accounts, now) {
  return accounts.flatMap(({ account, pins, checkIns }) => {
    const available = pins.filter(pin => pin.is_active !== false && pin.vendor_account_id === account.id);
    const problem = account.vendor_profile_public === false
      ? "Publish your profile to check in."
      : !available.length ? "Create a pin to check in."
        : checkInError(account.vendor_tier || "free", checkIns, now, now, now + 1);
    return (available.length ? available : [null]).map(pin => {
      const active = pin && checkIns.find(stop => stop.vendor_account_id === account.id &&
        stop.vendor_pin_id === pin.id && ["live", "paused"].includes(stop.status) &&
        Date.parse(stop.checkin_end_time) > now);
      return { account, pin, active, problem: active ? "" : problem };
    });
  });
}

export function previewPath(option, params, now) {
  if (!option?.pin || option.problem || option.active) return null;
  const time = readWidgetTime(params, now);
  const query = new URLSearchParams({ accountId: option.account.id, pinId: option.pin.id, widget: "1" });
  if (time.hours === "custom") query.set("endAt", String(time.end || 0));
  else query.set("hours", String(time.hours));
  return "/VendorPinPreview?" + query;
}
