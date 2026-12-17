import { enableOneSignalPush } from "@/lib/pushNotifications";
import { savePushSubscription } from "@/lib/savePushSubscription";
import { isYarditMobileApp, enablePhoneAlerts, getAlertPreferences } from "@/lib/phoneAlerts";

export const declinedPromptKey = (userId) => `yardit_push_prompt_declined_${userId}`;
export const afterSetupPromptKey = (userId) => `yardit_push_prompt_after_setup_${userId}`;
export const lastPushErrorKey = (userId) => `yardit_push_last_error_${userId}`;

export const phonePromptKey = (userId) => `yardit_phone_asked_${userId}`;

export async function shouldOfferPhoneAlerts(user) {
  if (!user?.id || !isYarditMobileApp()) return false;
  if (localStorage.getItem(phonePromptKey(user.id)) === "true" ||
      localStorage.getItem(declinedPromptKey(user.id)) === "true") return false;
  const pref = await getAlertPreferences(user);
  // Respect legacy opt-outs, including users who chose "off" before native alerts existed.
  return pref?.push_enabled !== false && pref?.native_push_enabled !== true;
}

export async function enablePushPromptSubscription(user) {
  if (isYarditMobileApp()) return enablePhoneAlerts(user);
  const result = await enableOneSignalPush({ userId: user.id });
  const subscriptionId = result.subscriptionId;
  if (result.status === "enabled" && subscriptionId) {
    if (!await savePushSubscription({ subscriptionId })) return { status: "not_enabled" };
    localStorage.removeItem(lastPushErrorKey(user.id));
  } else {
    localStorage.setItem(lastPushErrorKey(user.id), result.status || "not_enabled");
  }
  return { ...result, subscriptionId };
}