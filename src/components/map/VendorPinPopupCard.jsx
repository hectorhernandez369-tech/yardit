import { ArrowUpRight, Check, MapPin, Plus, Store } from "lucide-react";
import { format } from "date-fns";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { getVendorDisplayName } from "@/lib/vendorAccountIdentity";
import VendorPinShareButton from "./VendorPinShareButton";

export default function VendorPinPopupCard({ pin, account, checkIn, added, onViewPage, onAddToMap, shareActive = true }) {
  const name = getVendorDisplayName(account) || pin.pin_name || "Vendor";
  const pinName = String(pin.pin_name || "").trim();
  const separatePinName = pinName && pinName.toLowerCase() !== name.trim().toLowerCase();
  const category = String(account.business_category || "").replaceAll("_", " ");
  const subtitle = [separatePinName ? pinName : "", category].filter(Boolean).join(" · ");
  const scheduled = checkIn.status === "scheduled_live";
  const endTime = new Date(checkIn.checkin_end_time);
  const hasEndTime = Number.isFinite(endTime.getTime());
  const address = checkIn.checkin_display_address || "Location on map";

  return (
    <article className="w-full p-3.5 text-slate-700" aria-label={`${name} location`}>
      <div className="flex items-center gap-2.5 pr-6">
        <Avatar className="h-11 w-11 rounded-xl border border-slate-200 bg-white" aria-hidden="true">
          <AvatarImage src={pin.pin_logo_url || account.business_logo} alt="" className="object-contain" />
          <AvatarFallback className="rounded-xl bg-[#EDF4F1] text-[#30675F]">
            <Store className="h-5 w-5" />
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 break-words text-[15px] font-semibold leading-5 tracking-tight text-[#244A43]" title={name}>{name}</h3>
          {subtitle && <p className="truncate text-[11px] leading-4 text-slate-500" title={subtitle}>{subtitle}</p>}
        </div>
      </div>

      <div className="mt-3 rounded-xl bg-[#F1F6F3] px-2.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] leading-4">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#30675F]">
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${scheduled ? "bg-slate-400" : "bg-emerald-600"}`} />
            {scheduled ? "Scheduled stop" : "Checked in"}
          </span>
          {hasEndTime && <span className="text-slate-500">Until <time dateTime={endTime.toISOString()}>{format(endTime, "h:mm a")}</time></span>}
        </div>
        <div className="mt-1.5 flex items-start gap-1.5">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#53736A]" aria-hidden="true" />
          <p className="line-clamp-2 break-words text-xs leading-[17px] text-slate-700" title={address}>{address}</p>
        </div>
      </div>

      {pin.description && <p className="vendor-pin-description line-clamp-2 break-words text-xs leading-[17px] text-slate-500">{pin.description}</p>}

      <div className={`mt-3 grid gap-1.5 ${scheduled ? "grid-cols-2" : "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_40px]"}`}>
        <Button type="button" size="sm" onClick={(event) => { event.stopPropagation(); onViewPage(); }}
          className="h-10 gap-1 rounded-lg bg-[#2C6258] px-2 text-xs font-semibold text-white shadow-none hover:bg-[#244F48]">
          View page <ArrowUpRight aria-hidden="true" />
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={added}
          onClick={(event) => { event.stopPropagation(); onAddToMap(); }}
          className="h-10 gap-1 rounded-lg border-slate-200 px-2 text-xs text-[#30675F] shadow-none hover:bg-[#F1F6F3]">
          {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}{added ? "Added" : "Add to Map"}
        </Button>
        <VendorPinShareButton pin={pin} account={account} checkIn={checkIn} active={shareActive} iconOnly />
      </div>
    </article>
  );
}
