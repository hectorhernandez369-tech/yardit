import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { hasVerifiedPrimaryAddress } from "@/lib/trustActions";
import { enablePushPromptSubscription, phonePromptKey } from "@/lib/pushPromptActions";
import PushCategoryRow from "./PushCategoryRow";
import AlertsPushGroup from "./AlertsPushGroup";
import VendorSubscriptionManager from "./VendorSubscriptionManager";
import { getAlertPreferences, isYarditMobileApp, saveAlertPreferences } from "@/lib/phoneAlerts";
import { Button } from "@/components/ui/button";
import PushDebugPanel from "./PushDebugPanel";

const defaults = {
  push_enabled: false,
  alerts_push_enabled: true,
  account_alerts_push_enabled: true,
  billing_alerts_push_enabled: true,
  approval_alerts_push_enabled: true,
  safety_alerts_push_enabled: true,
  support_alerts_push_enabled: true,
  policy_alerts_push_enabled: true,
  saved_listing_push_enabled: false,
  listings_near_me_push_enabled: false,
  listings_near_me_radius_miles: 2,
  vendor_near_me_push_enabled: false,
  vendor_near_me_radius_miles: 2,
  marketing_push_enabled: false,
};

export default function NotificationPushSettings({ user, onVerifyAddress }) {
  const queryClient = useQueryClient();
  const mobile = isYarditMobileApp();
  const verifiedAddress = hasVerifiedPrimaryAddress(user);
  const { data: preference, isLoading: loadingPreference, isError: preferenceError, refetch } = useQuery({
    queryKey: ["notificationPreference", user?.id],
    queryFn: () => getAlertPreferences(user),
    enabled: !!user?.id,
  });
  const { data: subscriptions = [] } = useQuery({
    queryKey: ["pushSubscription", user?.id],
    queryFn: () => base44.entities.PushSubscription.filter({ user_id: user.id }),
    enabled: !!user?.id,
  });
  const pushSubscription = subscriptions.find((item) => item.permission_status === "enabled" && item.is_active === true && item.onesignal_subscription_id);

  const saveMutation = useMutation({
    mutationFn: (patch) => saveAlertPreferences(user, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notificationPreference", user?.id] }),
    onError: () => toast.error("Could not save alert settings. Please try again."),
  });

  const phoneTest = useMutation({
    mutationFn: async () => {
      const response = await base44.functions.invoke("testPhoneAlert", {});
      return response?.data ?? response;
    },
    onSuccess: (data) => {
      if (data?.accepted) toast.message("Test requested. Check your phone for the Yardit alert.");
      else toast.error(data?.reason || "The phone test did not go through.");
    },
    onError: () => toast.error("Could not request a phone test. Please try again."),
  });

  const masterPushMutation = useMutation({
    mutationFn: async (enabled) => {
      if (!enabled) {
        // Turn off delivery first, even if cleanup of an old browser device fails.
        await saveAlertPreferences(user, { native_push_enabled: false, push_enabled: false });
        const activeSubscriptions = subscriptions.filter((item) => item.is_active === true);
        await Promise.allSettled(activeSubscriptions.map((item) => base44.entities.PushSubscription.update(item.id, {
          is_active: false,
          updated_at: new Date().toISOString(),
        })));
        return { status: "disabled" };
      }

      return enablePushPromptSubscription(user);
    },
    onSuccess: async (result, enabled) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["notificationPreference", user?.id] }),
        queryClient.invalidateQueries({ queryKey: ["pushSubscription", user?.id] }),
        queryClient.invalidateQueries({ queryKey: ["vendorAlertDeviceReady", user?.id] }),
      ]);
      if (!enabled) {
        if (mobile) localStorage.setItem(phonePromptKey(user.id), "true");
        toast.success("Push notifications disabled.");
        return;
      }
      if (result?.status === "native_saved") {
        toast.success("Phone alerts saved. Test your phone below.");
      } else if (result?.status === "enabled") {
        toast.success("Push notifications enabled.");
      } else {
        toast.error("Push setup did not finish. Try Enable again.");
      }
    },
    onError: () => toast.error("Could not update push notifications. Please try again."),
  });

  const guardedToggle = (field, value) => {
    if ((field === "listings_near_me_push_enabled" || field === "vendor_near_me_push_enabled") && value && !verifiedAddress) {
      localStorage.setItem("yardit_pending_push_intent", field);
      onVerifyAddress?.();
      return;
    }
    if (value && !pushEnabled) {
      toast.message("Turn on push notifications above first.");
      return;
    }
    saveMutation.mutate({ [field]: value });
  };

  const pref = { ...defaults, ...(preference || {}) };
  const phoneSelected = pref.native_push_enabled === true;
  const pushEnabled = pref.push_enabled === true && (phoneSelected || (!mobile && !!pushSubscription));
  const pushBusy = loadingPreference || preferenceError || saveMutation.isPending || masterPushMutation.isPending;

  return <Card className="border-2 border-[#5DADA5]/30 shadow-sm">
    <CardHeader><CardTitle className="flex items-center gap-2 text-[#2C4F4E]"><Bell className="h-5 w-5" /> Notification Settings</CardTitle></CardHeader>
    <CardContent className="space-y-4">
      <p className="text-sm text-slate-600">Choose your push alerts. Your notification history stays available in Yardit.</p>
      {preferenceError && <p role="alert" className="text-sm text-red-700">
        Couldn’t load alert settings. <button type="button" className="underline" onClick={() => refetch()}>Try again</button>
      </p>}
      <div className="rounded-2xl bg-[#F3E6CF] p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="font-bold text-[#2C4F4E]">{mobile ? "Phone notifications" : "Push notifications"}</p>
            <p className="mt-1 text-xs text-slate-600">{preferenceError ? "Unavailable" : loadingPreference ? "Loading…" : pushEnabled ? (phoneSelected ? "Phone alerts selected" : "Enabled") : "Disabled"}</p>
          </div>
          <Switch
            checked={pushEnabled}
            disabled={pushBusy}
            onCheckedChange={(enabled) => masterPushMutation.mutate(enabled)}
            aria-label="Enable or disable push notifications"
          />
        </div>
        {mobile && <p className="mt-2 text-sm text-slate-700">Allow Yardit notifications in your phone settings. {pushEnabled
          ? "Turning this off stops push alerts for your account."
          : "Turn this on to send your selected alerts to phones signed in to Yardit instead of your browser."}</p>}
        {mobile && pushEnabled && phoneSelected && (
          <div className="mt-3 space-y-2 border-t border-[#2C4F4E]/20 pt-3">
            <Button type="button" disabled={phoneTest.isPending || pushBusy} onClick={() => phoneTest.mutate()} className="bg-[#2C4F4E] text-white">
              {phoneTest.isPending ? "Requesting test…" : "Test my phone"}
            </Button>
            <p role="status" className="text-sm text-slate-700">{phoneTest.isPending
              ? "Lock your phone now. Look for a Yardit alert in a few seconds."
              : "Sends one test to your signed-in Yardit account after six seconds. You can lock your screen."}</p>
          </div>
        )}
      </div>
      {!mobile && !phoneSelected && <PushDebugPanel user={user} storedSubscriptionId={pushSubscription?.onesignal_subscription_id} />}
      <AlertsPushGroup pref={pref} onGroupChange={(value) => guardedToggle("alerts_push_enabled", value)} onItemChange={guardedToggle} disabled={pushBusy} />
      <PushCategoryRow title="Saved listings opening" description="Get an alert when a saved sale or event opens." checked={pref.saved_listing_push_enabled} disabled={pushBusy} onCheckedChange={(value) => guardedToggle("saved_listing_push_enabled", value)} />
      <PushCategoryRow title="Listings Near Me" description="Get one daily summary of sales and events happening near your verified address." checked={pref.listings_near_me_push_enabled} disabled={pushBusy} onCheckedChange={(value) => guardedToggle("listings_near_me_push_enabled", value)} radius={pref.listings_near_me_radius_miles} onRadiusChange={(value) => saveMutation.mutate({ listings_near_me_radius_miles: value })} note={!verifiedAddress ? "Requires a verified address." : ""} />
      <PushCategoryRow title="Vendor Check-Ins Near Me" description="Get push alerts when vendors check in near your verified address." checked={pref.vendor_near_me_push_enabled} disabled={pushBusy} onCheckedChange={(value) => guardedToggle("vendor_near_me_push_enabled", value)} radius={pref.vendor_near_me_radius_miles} onRadiusChange={(value) => saveMutation.mutate({ vendor_near_me_radius_miles: value })} note={!verifiedAddress ? "Requires a verified address." : ""} />
      <PushCategoryRow title="Yardit announcements" description="Get optional news and launch announcements from Yardit." checked={pref.marketing_push_enabled === true} disabled={pushBusy} onCheckedChange={(value) => guardedToggle("marketing_push_enabled", value)} />
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><h4 className="mb-2 font-bold text-[#2C4F4E]">Vendors you follow</h4><VendorSubscriptionManager user={user} /></div>
    </CardContent>
  </Card>;
}
