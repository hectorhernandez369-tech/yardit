import { useState } from "react";
import { Loader2, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { isLiveVendorCheckIn } from "@/lib/vendorTiers";
import { getShareMessage } from "@/lib/socialShareMessage";

export default function VendorPinShareButton({ pin, account, checkIn, iconOnly = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const share = async (event) => {
    event.stopPropagation();
    setError("");
    if (!isLiveVendorCheckIn(checkIn) || pin.is_active === false || account.is_active === false) {
      setError("This vendor is no longer checked in at this location.");
      return;
    }
    const url = new URL("/", window.location.origin);
    url.searchParams.set("vendorPin", pin.id);
    const businessName = account.business_name || account.vendor_display_name || "This vendor";
    const message = `${getShareMessage({ title: businessName })} Find their current location below.`;
    setBusy(true);
    try {
      if (navigator.share) {
        await navigator.share({ title: businessName, text: message, url: url.href });
      } else {
        await navigator.clipboard.writeText(`${message}\n\n${url.href}`);
        toast.success("Vendor message and location link copied.");
      }
    } catch (failure) {
      if (failure?.name !== "AbortError") setError("Unable to share the vendor link. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  if (checkIn.status !== "live") return null;
  return <>
    <Button type="button" size={iconOnly ? "icon" : "sm"} variant="outline"
      aria-label={iconOnly ? (busy ? "Sharing vendor location" : "Share vendor location") : undefined}
      title={iconOnly ? "Share vendor location" : undefined}
      className={iconOnly ? "h-10 w-10 rounded-lg border-slate-200 text-[#30675F] shadow-none hover:bg-[#F1F6F3]" : "h-7 w-full gap-1.5 px-2 text-[11px]"}
      onClick={share} disabled={busy}>
      {iconOnly && busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Share2 className="h-3 w-3" aria-hidden="true" />}
      {!iconOnly && (busy ? "Sharing…" : "Share")}
    </Button>
    {error && <p role="alert" className={`text-xs text-destructive ${iconOnly ? "col-span-full" : ""}`}>{error}</p>}
  </>;
}
