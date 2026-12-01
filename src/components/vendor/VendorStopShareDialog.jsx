import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import useVendorStopShare from "@/hooks/useVendorStopShare";
import VendorStopSharePreview from "./VendorStopSharePreview";
import VendorStopShareActions from "./VendorStopShareActions";

export default function VendorStopShareDialog({ pinId, checkInId, onClose }) {
  const share = useVendorStopShare(pinId, checkInId);
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="rounded-2xl" onClick={(event) => event.stopPropagation()}>
      <DialogHeader>
        <DialogTitle>Share message</DialogTitle>
        <DialogDescription>Your browser couldn't share or copy automatically. Select the message below to copy it manually, or try copying again.</DialogDescription>
      </DialogHeader>
      {share.checking && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Checking current hours and location…</p>}
      {share.error && <div className="space-y-3"><p role="alert" className="text-sm text-destructive">{share.error}</p><Button variant="outline" onClick={() => share.refresh()} disabled={share.checking}>Check again</Button></div>}
      {share.payload && <>
        <VendorStopSharePreview payload={share.payload} stop={share.stop} />
        <VendorStopShareActions {...share} />
      </>}
    </DialogContent>
  </Dialog>;
}
