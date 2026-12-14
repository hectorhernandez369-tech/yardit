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

