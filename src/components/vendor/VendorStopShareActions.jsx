import { useState } from "react";
import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { buildVendorStopShare } from "@/lib/vendorStopShare";

export default function VendorStopShareActions({ stop, payload, checking, confirmedAt, refresh }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const copy = async () => {
    if (busy || checking) return;
    const current = buildVendorStopShare({ ...stop, origin: window.location.origin });
    if (!current || Date.now() - confirmedAt > 15000) {
      setStatus("Updating the current hours and location…");
      await refresh();
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      await navigator.clipboard.writeText(`${current.text}\n\n${current.url}`);
      setStatus("Message, hours, location, and link copied. Paste them into your post.");
    } catch {
      setStatus("Select the message below and copy it manually.");
    } finally { setBusy(false); }
  };
  return <div className="space-y-3">
    <label className="block space-y-2 text-sm font-medium">Share message
      <Textarea aria-label="Share message" readOnly rows={6} value={`${payload.text}\n\n${payload.url}`} onFocus={(event) => event.target.select()} className="resize-none text-sm" />
    </label>
    {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
    <Button type="button" variant="outline" onClick={copy} disabled={busy || checking} className="gap-2"><Copy className="h-4 w-4" />Try copying</Button>
  </div>;
}
