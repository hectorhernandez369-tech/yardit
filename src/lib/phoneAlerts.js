import { base44 } from "@/api/base44Client";

// A referrer, generic WebView, or saved browser flag alone does not identify a store app.
export function isYarditMobileApp(win = globalThis.window, nav = globalThis.navigator) {
  const ua = nav?.userAgent || "";
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || (nav?.platform === "MacIntel" && nav?.maxTouchPoints > 1);
  return !!(mobile && (win?.ReactNativeWebView?.postMessage || /\bBase44App\b/i.test(ua) ||
    /^(ios|android)$/.test(win?.YarditNativeCheckout?.platform || "")));
}

// Some legacy accounts have multiple rows. Use the same one as the sender,
// including when another device saved a preference after this page loaded.
export async function getAlertPreferences(user) {
  if (!user?.id) throw new Error("Sign in to change alert settings.");
  const [row] = await base44.entities.NotificationPreference.filter({ user_id: user.id }, "-created_date", 1);
  return row || null;
}

export async function saveAlertPreferences(user, patch) {
  const row = await getAlertPreferences(user);
  const data = { ...patch, last_updated_at: new Date().toISOString() };
  const prefs = base44.entities.NotificationPreference;
  if (row) return prefs.update(row.id, data);
  return prefs.create({ ...data, user_id: user.id });
}

export async function enablePhoneAlerts(user) {
  if (!isYarditMobileApp()) throw new Error("Open the installed Yardit app to enable phone alerts.");
  await saveAlertPreferences(user, { push_enabled: true, native_push_enabled: true });
  return { status: "native_saved" };
}
