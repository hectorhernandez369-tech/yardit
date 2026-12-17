import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { isAccountSetupComplete } from "@/lib/accountSetup";
import { isDevBypassUser } from "@/lib/createListingHelpers";
import { afterSetupPromptKey, phonePromptKey, shouldOfferPhoneAlerts } from "@/lib/pushPromptActions";
import { enablePhoneAlerts } from "@/lib/phoneAlerts";

export default function PushSubscribePrompt({ user }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const queryClient = useQueryClient();
  const ready = isDevBypassUser(user) || isAccountSetupComplete(user);
  const userId = user?.id;

  useEffect(() => {
    if (!userId || !ready || sessionStorage.getItem("yardit_halloween_fast_onboarding") === "true") return;
    let active = true;
    // Do not mark a prompt as answered while a timer is pending. Dashboard
    // redirects and React remounts can cancel it before the user sees anything.
    const timer = setTimeout(async () => {
      const offer = await shouldOfferPhoneAlerts({ id: userId }).catch(() => false);
      if (!active) return;
      sessionStorage.removeItem(afterSetupPromptKey(userId));
      if (offer) setOpen(true);
    }, 1200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userId, ready]);

  const handleDecline = () => {
    if (busy) return;
    localStorage.setItem(phonePromptKey(userId), "true");
    setOpen(false);
  };

  const handleSubscribe = async () => {
    setError("");
    setBusy(true);
    try {
      await enablePhoneAlerts(user);
      queryClient.invalidateQueries({ queryKey: ["notificationPreference", userId] });
      queryClient.invalidateQueries({ queryKey: ["vendorAlertDeviceReady", userId] });
      setOpen(false);
      toast.success("Phone alerts saved. Test your phone under Notifications → Alert Settings.");
    } catch {
      setError("Couldn’t save phone alerts. Please try again or use Alert Settings later.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open && ready} onOpenChange={(next) => { if (!next) handleDecline(); }}>
      <DialogContent className="max-w-sm rounded-3xl border-2 border-[#2C4F4E] bg-[#F3E6CF] p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl font-black text-[#2C4F4E]"><Bell className="h-5 w-5 text-[#F4A849]" /> Get Yardit alerts on your phone?</DialogTitle>
          <DialogDescription className="text-sm leading-6 text-slate-700">
            Receive listing and account updates on phones signed in to Yardit, even when the app is closed. This switches delivery from browser to phone and keeps your alert choices.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm text-slate-700">Allow notifications in your phone settings. Choose nearby listings and vendor alerts under Notifications → Alert Settings.</p>
        {error && <p role="alert" className="rounded-2xl bg-white/70 p-3 text-sm font-semibold text-[#2C4F4E]">{error}</p>}
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={handleDecline} disabled={busy} className="border-[#2C4F4E]/30">No thanks</Button>
          <Button onClick={handleSubscribe} disabled={busy} className="bg-[#F4A849] font-black text-[#2C4F4E] hover:bg-[#E39635]">
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Enable phone alerts
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
