import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

// This is only shown when the browser cannot share or copy automatically.
export default function SocialShareMessageDialog({ message, url, onClose }) {
  const fullMessage = message.includes(url) ? message : `${message}\n\n${url}`;
  const [status, setStatus] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(fullMessage);
      setStatus("Message and link copied. Paste them into your app.");
    } catch {
      setStatus("Select the message below and copy it manually.");
    }
  };
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent onClick={(event) => event.stopPropagation()}>
      <DialogHeader>
        <DialogTitle>Share message</DialogTitle>
        <DialogDescription>Your browser couldn't share or copy automatically. Select the message to copy it manually, or try copying again.</DialogDescription>
      </DialogHeader>
      <label className="space-y-2 text-sm font-medium">Message and link
        <Textarea aria-label="Share message and link" readOnly value={fullMessage} onFocus={(event) => event.target.select()} rows={6} />
      </label>
      {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
      <Button type="button" onClick={copy}>Try copying</Button>
    </DialogContent>
  </Dialog>;
}
