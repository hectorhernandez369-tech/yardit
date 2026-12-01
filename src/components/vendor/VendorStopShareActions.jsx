import { useState } from "react";
import { Copy, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { buildVendorStopShare } from "@/lib/vendorStopShare";

export default function VendorStopShareActions({ stop, payload, checking, confirmedAt, refresh }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const share = async (method) => {
    if (busy || checking) return;
    const current = buildVendorStopShare({ ...stop, origin: window.location.origin });
    if (!current || Date.now() - confirmedAt > 15000) {
      setStatus("Updating this stop. Review the refreshed details, then share again.");
      await refresh();
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      if (method === "copy") {
        await navigator.clipboard.writeText(`${current.text}\n\n${current.url}`);
        setStatus("Message, hours, location, and link copied. Paste them into your post.");
      } else {
        await navigator.share({ title: current.title, text: current.text, url: current.url });
      }
    } catch (error) {
      if (error?.name !== "AbortError") setStatus(method === "copy"
        ? "Copy isn't available here. Select the message below and copy it manually."
        : "Sharing isn't available here. Use Copy message and link below.");
    } finally { setBusy(false); }
  };
  return <div className="space-y-3">
    <label className="block space-y-2 text-sm font-medium">Share message
      <Textarea aria-label="Share message" readOnly rows={6} value={`${payload.text}\n\n${payload.url}`} onFocus={(event) => event.target.select()} className="resize-none text-sm" />
    </label>
    <p className="text-xs text-muted-foreground">If your social app leaves out the message, copy it here and paste it into your post.</p>
    {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
    <div className="flex flex-col gap-2 sm:flex-row">
      {typeof navigator.share === "function" && <Button type="button" onClick={() => share("native")} disabled={busy || checking} className="gap-2"><Share2 className="h-4 w-4" />Share via apps</Button>}
      <Button type="button" variant="outline" onClick={() => share("copy")} disabled={busy || checking} className="gap-2"><Copy className="h-4 w-4" />Copy message and link</Button>
    </div>
  </div>;
}
