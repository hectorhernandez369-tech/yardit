import { useState } from "react";
import { Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { shareWithAutoCopy } from "@/lib/directShare";
import { buildVendorStopShare } from "@/lib/vendorStopShare";
import useVendorStopShare from "@/hooks/useVendorStopShare";
import VendorStopShareDialog from "@/components/vendor/VendorStopShareDialog";

export default function VendorPinShareButton({ pin, account, checkIn, iconOnly = false, className, active = true }) {
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const eligible = !!pin?.id && !!checkIn?.id && checkIn.status === "live" && pin.is_active !== false && account?.is_active !== false;
  const share = useVendorStopShare(pin?.id, checkIn?.id, { active: active && eligible });
  const preparing = !share.ready && share.checking;

  const handleShare = async (event) => {
    event.stopPropagation();
    if (sharing) return;
    const current = share.stop && buildVendorStopShare({ ...share.stop, origin: window.location.origin });
    if (!current || Date.now() - share.confirmedAt >= 15000) {
      toast.error(share.error || "Checking the latest hours and location. Please try again in a moment.");
      void share.refresh();
      return;
    }
    setSharing(true);
    try {
      // Both browser actions start in this tap, while user activation is still available.
      const result = await shareWithAutoCopy(current);
      if (result.status === "copied") toast.success("Message, hours, location, and link copied. Paste them into your post.");
      if (result.status === "unavailable") setFallbackOpen(true);
    } finally {
      setSharing(false);
    }
  };

  if (!eligible) return null;
  const label = preparing ? "Preparing share…" : "Share vendor location";
  return <>
    <Button type="button" size={iconOnly ? "icon" : "sm"} variant="outline"
      disabled={sharing || preparing || (!share.ready && !share.error)}
      aria-label={iconOnly ? label : undefined}
      title={share.error || label}
      aria-busy={sharing || preparing}
      className={className || (iconOnly ? "h-10 w-10 rounded-lg border-slate-200 text-[#30675F] shadow-none hover:bg-[#F1F6F3]" : "h-9 gap-1.5 px-3 text-xs")}
      onClick={handleShare}>
      {preparing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Share2 className="h-3.5 w-3.5" aria-hidden="true" />}
      {!iconOnly && (preparing ? "Preparing…" : "Share")}
    </Button>
    {fallbackOpen && <VendorStopShareDialog pinId={pin.id} checkInId={checkIn.id} onClose={() => setFallbackOpen(false)} />}
  </>;
}
