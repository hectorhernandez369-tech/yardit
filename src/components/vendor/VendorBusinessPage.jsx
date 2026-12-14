import React, { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Pencil } from "lucide-react";
import VendorActivePinPreview from "@/components/vendor/my-page/VendorActivePinPreview";
import VendorUpdatesPanel from "@/components/vendor/my-page/VendorUpdatesPanel";
import VendorPublicPreview from "@/components/vendor/my-page/VendorPublicPreview";
import VendorPhotoGallery from "@/components/vendor/my-page/VendorPhotoGallery";
import VendorDetailsForm from "@/components/vendor/my-page/VendorDetailsForm";

export default function VendorBusinessPage({ account, pins, checkIns, updates, onRefresh }) {
  const [previewMode, setPreviewMode] = useState(false);
  const detailsFormRef = useRef(null);

  if (previewMode) {
    return (
      <div className="fixed inset-0 z-[2000] overflow-y-auto bg-[#FBFAF7]">
        <div className="sticky top-0 z-10 border-b border-[#2C4F4E]/20 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5DADA5]">Public Page Preview</p>
              <p className="text-sm text-slate-600">This is how customers will see your vendor page.</p>
            </div>
            <Button onClick={() => setPreviewMode(false)} className="shrink-0 bg-[#5DADA5] hover:bg-[#4A9B93] text-white">Back to Editing</Button>
          </div>
        </div>
        <div className="mx-auto max-w-7xl p-3 pb-32 sm:p-5 sm:pb-28 lg:p-6 lg:pb-28">
          <VendorPublicPreview account={{ ...account, location: [account.business_city, account.business_state].filter(Boolean).join(", ") }} pins={pins} checkIns={checkIns} updates={updates} onRefresh={onRefresh} />
        </div>
      </div>
    );
  }

  const liveItems = (checkIns || []).filter((item) => item.status === "live" && new Date(item.checkin_end_time) > new Date());
  const liveCount = liveItems.length;

  const handleEditClick = () => {
    const detailsCard = document.getElementById("vendor-profile-editor");
    if (detailsCard) {
      detailsCard.scrollIntoView({ behavior: "smooth", block: "center" });
      const expandButton = detailsCard.querySelector("button[type='button']");
      if (expandButton?.getAttribute("aria-expanded") === "false") expandButton.click();
    }
  };

  return (
    <div className="space-y-2 sm:space-y-5 min-w-0">
      <div id="vendor-my-page-card" className="rounded-2xl sm:rounded-3xl border border-[#2C4F4E]/15 bg-white p-3 sm:p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base sm:text-xl font-black text-[#2C4F4E]">My Page</h2>
            <p className="truncate text-xs sm:text-sm text-slate-600">Manage your public feed, photos, and live locations.</p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button id="vendor-edit-button" onClick={handleEditClick} size="sm" variant="outline" className="h-8 rounded-full px-3 text-xs sm:h-9 sm:px-4 sm:text-sm gap-1.5">
              <Pencil className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Edit</span>
            </Button>
            <Button id="vendor-public-preview-button" onClick={() => setPreviewMode(true)} size="sm" className="h-8 shrink-0 rounded-full bg-[#F4A849] px-3 text-xs text-[#2C4F4E] hover:bg-[#E39635] sm:h-9 sm:px-4 sm:text-sm">View Public Page</Button>
          </div>
        </div>
        <div className="mt-2 flex gap-1.5 sm:mt-3 sm:gap-3 text-center">
          <div className="rounded-xl sm:rounded-2xl bg-[#F3E6CF] px-2.5 py-1.5 sm:px-3 sm:py-2"><p className="text-sm sm:text-base font-black text-[#2C4F4E]">{(account.photo_urls || []).length}</p><p className="text-[10px] sm:text-[11px] text-slate-600">Photos</p></div>
          <div className="rounded-xl sm:rounded-2xl bg-[#F3E6CF] px-2.5 py-1.5 sm:px-3 sm:py-2"><p className="text-sm sm:text-base font-black text-[#2C4F4E]">{updates.length}</p><p className="text-[10px] sm:text-[11px] text-slate-600">Posts</p></div>
          <div className="rounded-xl sm:rounded-2xl bg-[#F3E6CF] px-2.5 py-1.5 sm:px-3 sm:py-2"><p className="text-sm sm:text-base font-black text-[#2C4F4E]">{liveCount}</p><p className="text-[10px] sm:text-[11px] text-slate-600">Live</p></div>
        </div>
      </div>

      <div className="space-y-2 sm:space-y-5 min-w-0">
        {account.vendor_profile_public === false && <VendorDetailsForm account={account} onRefresh={onRefresh} />}
        <VendorActivePinPreview account={account} pins={pins} checkIns={checkIns} />
        <VendorPhotoGallery account={account} onRefresh={onRefresh} />
        {account.vendor_profile_public !== false && <>
          <VendorUpdatesPanel account={account} updates={updates} onRefresh={onRefresh} />
          <VendorDetailsForm account={account} onRefresh={onRefresh} />
        </>}
      </div>
    </div>
  );
}
