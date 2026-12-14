import React, { useState } from "react";
import { Bell, Heart } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/AuthContext";
import { manageVendorFollow } from "@/lib/vendorFollows";
import VendorAlertSettings from "./VendorAlertSettings";

export default function VendorNotifyButton({ account }) {
  const { user, isAuthenticated, isLoadingAuth, navigateToLogin } = useAuth();
  const shopper = isAuthenticated ? user : null;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const queryKey = ["vendorFollow", shopper?.id, account.id];
  const owner = account.is_owner === true || !!shopper && (account.owner_user_id === shopper.id || (!!shopper.email && account.owner_email === shopper.email));
  const state = useQuery({
    queryKey,
    enabled: !!shopper?.id && !owner,
    queryFn: async () => (await manageVendorFollow("get", { vendor_account_id: account.id })).subscription,
  });
  const subscription = state.data;
  const following = !!subscription?.is_following;
  const alertsOn = !!subscription?.subscription_enabled;

  const update = useMutation({
    mutationFn: ({ action, ...fields }) => manageVendorFollow(action, { vendor_account_id: account.id, ...fields }),
    onSuccess: ({ subscription: saved }) => {
      queryClient.setQueryData(queryKey, saved);
      queryClient.invalidateQueries({ queryKey: ["vendorFollows", shopper.id] });
    },
  });
  const needsLogin = () => {
    if (shopper) return false;
    navigateToLogin(window.location.href);
    return true;
  };
  const toggleFollow = async () => {
    if (needsLogin()) return;
    try {
      await update.mutateAsync({ action: following ? "unfollow" : "follow" });
      toast.success(following ? "Removed from Following. Nearby alerts are off." : "Saved to Following.");
    } catch {
      toast.error("Could not update Following. Please try again.");
    }
  };

  if (state.isError && !state.data) {
    return <p role="alert" className="text-sm text-slate-700">Couldn’t load your follow settings. <button type="button" className="underline" onClick={() => state.refetch()}>Try again</button></p>;
  }
  const disabled = owner || isLoadingAuth || state.isLoading || update.isPending;
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant={following ? "secondary" : "outline"} aria-pressed={following} disabled={disabled}
        title={following ? "Unfollow this business and stop its alerts" : "Save this business to Following"}
        onClick={toggleFollow} className="min-h-11 rounded-full border-[#2C4F4E]/30 text-[#2C4F4E]">
        <Heart className={following ? "fill-current" : ""} /> {following ? "Following" : "Follow"}
      </Button>
      <Button type="button" variant="outline" disabled={disabled} onClick={() => { if (!needsLogin()) setEditing(true); }}
        className="min-h-11 rounded-full border-[#2C4F4E]/30 text-[#2C4F4E]">
        <Bell /> {alertsOn ? "Manage nearby alerts" : "Notify me when nearby"}
      </Button>
      {editing && shopper && (
        <VendorAlertSettings user={shopper} subscription={subscription} businessName={account.business_name}
          onSave={(fields) => update.mutateAsync({ action: "set_alerts", ...fields })} onClose={() => setEditing(false)} />
      )}
    </div>
  );
}
