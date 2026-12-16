import { base44 } from "@/api/base44Client";

// An Android referrer or a saved browser flag alone does not identify a store app.
export function isYarditMobileApp(win = globalThis.window, nav = globalThis.navigator) {
  const ua = nav?.userAgent || "";
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || (nav?.platform === "MacIntel" && nav?.maxTouchPoints > 1);
  return !!(mobile && (win?.ReactNativeWebView?.postMessage || /\bBase44App\b/i.test(ua) ||
    /^(ios|android)$/.test(win?.YarditNativeCheckout?.platform || "")));
}

export async function enablePhoneAlerts(user) {
  if (!user?.id || !isYarditMobileApp()) throw new Error("Open the installed Yardit app to enable phone alerts.");
  const prefs = base44.entities.NotificationPreference;
  const [row] = await prefs.filter({ user_id: user.id }, "-created_date", 1);
  const patch = { push_enabled: true, native_push_enabled: true, last_updated_at: new Date().toISOString() };
  if (row) await prefs.update(row.id, patch);
  else await prefs.create({ ...patch, user_id: user.id });
  return { status: "native_saved" };
}
