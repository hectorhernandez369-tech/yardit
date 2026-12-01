import { useState } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import VendorStopShareDialog from "@/components/vendor/VendorStopShareDialog";

export default function VendorPinShareButton({ pin, account, checkIn, iconOnly = false, className }) {
  const [open, setOpen] = useState(false);
  if (!pin?.id || !checkIn?.id || checkIn.status !== "live" || pin.is_active === false || account?.is_active === false) return null;
  return <>
    <Button type="button" size={iconOnly ? "icon" : "sm"} variant="outline"
      aria-label={iconOnly ? "Share vendor location" : undefined}
      title={iconOnly ? "Share vendor location" : undefined}
      className={className || (iconOnly ? "h-10 w-10 rounded-lg border-slate-200 text-[#30675F] shadow-none hover:bg-[#F1F6F3]" : "h-9 gap-1.5 px-3 text-xs")}
      onClick={(event) => { event.stopPropagation(); setOpen(true); }}>
      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />{!iconOnly && "Share"}
    </Button>
    {open && <VendorStopShareDialog pinId={pin.id} checkInId={checkIn.id} onClose={() => setOpen(false)} />}
  </>;
}
