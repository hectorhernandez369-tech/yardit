import { Clock, MapPin, Store } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

export default function VendorStopSharePreview({ payload, stop }) {
  return (
    <section className="space-y-3 rounded-xl border bg-muted/30 p-4" aria-label="Current stop preview">
      <div className="flex items-center gap-3">
        <Avatar className="h-12 w-12 rounded-xl border bg-background">
          <AvatarImage src={stop.pin.pin_logo_url || stop.account.business_logo} alt={`${payload.name} logo`} className="object-contain" />
          <AvatarFallback className="rounded-xl"><Store aria-hidden="true" /></AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="break-words font-semibold">{payload.name}</p>
          <p className="text-sm font-semibold text-primary">Here now</p>
        </div>
      </div>
      {payload.pinName && payload.pinName.toLocaleLowerCase() !== payload.name.toLocaleLowerCase() && <p className="text-sm text-muted-foreground">{payload.pinName}</p>}
      <p className="flex items-start gap-2 text-sm"><Clock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span>{payload.hours}</span></p>
      <p className="flex items-start gap-2 text-sm"><MapPin className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /><span className="break-words">{payload.address}</span></p>
    </section>
  );
}
