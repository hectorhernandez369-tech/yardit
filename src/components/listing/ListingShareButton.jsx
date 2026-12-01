import { useState } from "react";
import { Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { shareWithAutoCopy } from "@/lib/directShare";
import { getShareMessage, getShareTitle } from "@/lib/socialShareMessage";
import SocialShareMessageDialog from "@/components/listing/SocialShareMessageDialog";

export default function ListingShareButton({ listing, listingUrl, className, buttonLabel = "Share Listing" }) {
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shareTitle = getShareTitle(listing);
  const shareText = getShareMessage(listing);

  const handleShare = async (event) => {
    event.stopPropagation();
    if (sharing) return;
    setSharing(true);
    try {
      // Start both browser actions in this click, while native sharing is allowed.
      const result = await shareWithAutoCopy({ title: shareTitle, text: shareText, url: listingUrl });
      if (result.status === "copied") {
        toast.success("Message and link copied. Paste them into your app.");
      } else if (result.status === "unavailable") {
        setFallbackOpen(true);
      }
    } finally {
      setSharing(false);
    }
  };

  return <>
    <Button
      type="button"
      onClick={handleShare}
      disabled={sharing}
      aria-busy={sharing}
      className={className || "flex-1 gap-2 rounded-xl bg-slate-900 text-white hover:bg-slate-800 h-12 text-base font-semibold shadow-sm"}
    >
      <Share2 className="w-4 h-4" aria-hidden="true" />
      {sharing ? "Sharing…" : buttonLabel}
    </Button>
    {fallbackOpen && <SocialShareMessageDialog message={shareText} url={listingUrl} onClose={() => setFallbackOpen(false)} />}
  </>;
}
