import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import AddressSearchField from "@/components/admin/assisted/AddressSearchField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { enableOneSignalPush, PUSH_RADIUS_OPTIONS } from "@/lib/pushNotifications";
import { savePushSubscription } from "@/lib/savePushSubscription";
import { hasVerifiedPrimaryAddress } from "@/lib/trustActions";
import { createWebPushSetupUrl, isPlayStoreWebWrapper } from "@/lib/webPushHandoff";

const pushErrors = {
  blocked: "Allow notifications for Yardit in your browser or device settings, then try again.",
  needs_install: "Add Yardit to your Home Screen, then open it there to enable phone alerts.",
  unsupported: "This browser cannot receive notifications. Open this vendor page on a supported device.",
  onesignal_not_ready: "The notification service is still loading. Please try again in a moment.",
};

function initialArea(subscription, hasHome) {
  if (Number.isFinite(subscription?.area_latitude) && Number.isFinite(subscription?.area_longitude)) {
    return { label: subscription.area_label || "Saved area", fields: {} };
  }
  return hasHome ? { label: "My home", fields: { use_home: true } } : null;
}

export default function VendorAlertSettings({ user, subscription, businessName, onSave, onClose }) {
  const hasHome = hasVerifiedPrimaryAddress(user);
  const [area, setArea] = useState(() => initialArea(subscription, hasHome));
  const [radius, setRadius] = useState(subscription?.radius_miles || 5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const alertsOn = subscription?.subscription_enabled === true;
  const playWrapper = isPlayStoreWebWrapper();

  // Editing a radius or choosing alerts on a second device should preserve an existing phone registration.
  const delivery = useQuery({
    queryKey: ["vendorAlertDeviceReady", user.id],
    queryFn: async () => {
      const [devices, preferences] = await Promise.all([
        base44.entities.PushSubscription.filter({ user_id: user.id, is_active: true, permission_status: "enabled" }),
        base44.entities.NotificationPreference.filter({ user_id: user.id }),
      ]);
      return preferences[0]?.push_enabled === true && devices.some((device) => !!device.onesignal_subscription_id);
    },
    refetchOnWindowFocus: "always",
  });
  const needsHandoff = playWrapper && delivery.data === false;
  const setup = useQuery({
    queryKey: ["vendorPushSetupUrl", user.id],
    queryFn: createWebPushSetupUrl,
    enabled: needsHandoff,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const save = async (enabled) => {
    setError("");
    setBusy(true);
    try {
      if (enabled && !delivery.data) {
        if (playWrapper) throw new Error("Finish phone notification setup in your browser, then return here.");
        const result = await enableOneSignalPush({ userId: user.id });
        if (result.status !== "enabled" || !result.subscriptionId) {
          throw new Error(pushErrors[result.status] || "Device registration did not finish. Please try again.");
        }
        if (!await savePushSubscription({ subscriptionId: result.subscriptionId })) {
          throw new Error("Could not register this device. Please try again.");
        }
      }
      await onSave(enabled
        ? { subscription_enabled: true, radius_miles: radius, ...area.fields }
        : { subscription_enabled: false });
      toast.success(enabled ? "Nearby check-in alerts saved." : "Nearby alerts are off. You’re still following this business.");
      onClose();
    } catch (err) {
      setError(err?.response?.data?.error || err?.data?.error || err?.message || "Could not save your alert settings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="rounded-2xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Bell className="h-5 w-5" /> Nearby check-in alerts</DialogTitle>
          <DialogDescription>Get a phone alert when {businessName || "this business"} checks in near your chosen area.</DialogDescription>
        </DialogHeader>
        <fieldset disabled={busy} className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-semibold">Alert area</p>
            {area ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border p-2">
                <span className="min-w-0 break-words text-sm">{area.label}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => setArea(null)}>Change area</Button>
              </div>
            ) : (
              <>
                <AddressSearchField placeholder="Search city, ZIP, or address" onSelect={(address) => {
                  const label = [address.street, address.city, address.state, address.zip].filter(Boolean).join(", ") || address.formatted;
                  setArea({ label, fields: { area_label: label.slice(0, 120), area_latitude: address.lat, area_longitude: address.lng } });
                }} />
                {hasHome && <Button type="button" variant="outline" size="sm" onClick={() => setArea({ label: "My home", fields: { use_home: true } })}>Use my home</Button>}
              </>
            )}
          </div>
          <label className="block space-y-1 text-sm font-semibold">
            <span>Notify me within</span>
            <select value={radius} onChange={(event) => setRadius(Number(event.target.value))} className="block min-h-11 w-full rounded-lg border bg-white px-3">
              {PUSH_RADIUS_OPTIONS.map((miles) => <option key={miles} value={miles}>{miles} {miles === 1 ? "mile" : "miles"}</option>)}
            </select>
          </label>
        </fieldset>
        {needsHandoff && (
          <div className="space-y-2 text-sm">
            <p>Set up notifications in your browser. Return here to save this vendor’s alerts.</p>
            {setup.data && <a href={setup.data} target="_blank" rel="noreferrer" className="font-semibold underline">Open phone notification setup</a>}
            {setup.isLoading && <p role="status">Preparing notification setup…</p>}
            {setup.isError && <button type="button" className="underline" onClick={() => setup.refetch()}>Retry notification setup</button>}
            <button type="button" className="block underline" onClick={() => delivery.refetch()}>Check registration again</button>
          </div>
        )}
        {delivery.isError && <p role="alert" className="text-sm">Couldn’t check your phone registration. <button type="button" className="underline" onClick={() => delivery.refetch()}>Try again</button></p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {alertsOn && <Button type="button" variant="outline" disabled={busy} onClick={() => save(false)}>Turn off alerts</Button>}
          <Button type="button" disabled={!area || busy || delivery.isLoading || delivery.isError || needsHandoff} onClick={() => save(true)}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {alertsOn ? "Save changes" : subscription?.is_following ? "Enable alerts" : "Follow & enable alerts"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
