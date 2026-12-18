import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  COMMUNITY_GUIDELINES_VERSION, PRIVACY_VERSION, TERMS_VERSION, agreementUpdate,
  hasConfirmedAddress, hasPostingPhone, isAccountSetupComplete,
} from "@/lib/accountSetup";
import { normalizeUser } from "@/lib/normalizeUser";
import SetupAddressVerification from "@/components/profile/SetupAddressVerification";
import { afterSetupPromptKey } from "@/lib/pushPromptActions";
import { getPhoneValidationError } from "@/lib/profileValidation";

export default function AccountSetupModal({ user, setUser, step }) {
  const navigate = useNavigate();
  const posting = step === "posting";
  const needsPhone = posting && !hasPostingPhone(user);
  const needsAddress = posting && !hasConfirmedAddress(user);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState(() => ({
    phone: String(user.phone || user.phone_number || ""),
    terms_accepted: user.terms_accepted === true && user.terms_version === TERMS_VERSION,
    privacy_accepted: user.privacy_accepted === true && user.privacy_version === PRIVACY_VERSION,
    community_guidelines_accepted: user.community_guidelines_accepted === true && user.community_guidelines_version === COMMUNITY_GUIDELINES_VERSION,
    address_payload: null,
  }));

  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return undefined;

    const syncViewport = () => {
      document.documentElement.style.setProperty("--yardit-setup-modal-height", `${window.visualViewport.height}px`);
      document.documentElement.style.setProperty("--yardit-setup-modal-top", `${window.visualViewport.offsetTop || 0}px`);
    };

    syncViewport();
    window.visualViewport.addEventListener("resize", syncViewport);
    window.visualViewport.addEventListener("scroll", syncViewport);

    return () => {
      window.visualViewport.removeEventListener("resize", syncViewport);
      window.visualViewport.removeEventListener("scroll", syncViewport);
      document.documentElement.style.removeProperty("--yardit-setup-modal-height");
      document.documentElement.style.removeProperty("--yardit-setup-modal-top");
    };
  }, []);

  const handleFieldFocus = (event) => {
    const target = event.target;
    if (!target?.matches?.("input, textarea, [role='combobox']")) return;
    setTimeout(() => {
      target.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 250);
  };

  const phoneError = needsPhone && getPhoneValidationError(formData.phone);
  const requirementsMet = posting
    ? !phoneError && (!needsAddress || hasConfirmedAddress(formData.address_payload))
    : formData.terms_accepted && formData.privacy_accepted && formData.community_guidelines_accepted;

  const saveSetup = async () => {
    if (!requirementsMet || saving) return;
    setSaving(true);
    try {
      const payload = posting
        ? {
            ...(needsAddress ? formData.address_payload : {}),
            ...(needsPhone ? { phone: formData.phone.trim(), phone_number: formData.phone.trim() } : {}),
          }
        : agreementUpdate(new Date().toISOString());
      const updatedUser = normalizeUser(await base44.auth.updateMe(payload));
      setUser(updatedUser);
      if (isAccountSetupComplete(updatedUser)) {
        sessionStorage.setItem(afterSetupPromptKey(updatedUser.id), "true");
        window.dispatchEvent(new CustomEvent("yardit:account-setup-complete", { detail: { user: updatedUser } }));
      }
    } catch {
      toast.error("We couldn’t save your details. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open>
      <DialogContent className="yardit-account-setup-dialog sm:max-w-lg max-h-[92vh] overflow-hidden border border-slate-200/80 bg-white p-0 shadow-2xl shadow-slate-950/20 [&>button]:hidden flex flex-col">
        <div className="bg-gradient-to-br from-[#2C4F4E] via-[#36706C] to-[#5DADA5] px-5 py-3 text-white sm:px-6 sm:py-5">
          <div className="mb-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/90 sm:mb-4 sm:px-4 sm:py-2 sm:text-xs">
            Signed in to Yardit
          </div>
          <DialogHeader>
            <div className="mx-auto mb-3 hidden h-14 w-14 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25 sm:flex">
              <img
                src="https://media.base44.com/images/public/690f554506edf795e5d84121/e68545fc5_file_00000000f5dc71f5a5c8b2e79fd116b0.png"
                alt="Yardit Logo"
                className="h-10 w-10 object-contain"
              />
            </div>
            <DialogTitle className="text-center text-lg font-semibold tracking-tight text-white sm:text-2xl">{posting ? "Before you post" : "Welcome to Yardit"}</DialogTitle>
            <DialogDescription className="text-center text-slate-100">
              {posting
                ? "Yardit requires a phone number and confirmed address for posting."
                : "Review the agreements below to continue."}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div onFocusCapture={handleFieldFocus} className="yardit-account-setup-scroll space-y-4 px-5 py-4 flex-1 min-h-0 overflow-y-auto sm:space-y-5 sm:px-6 sm:py-6">
          {needsAddress && (
            <SetupAddressVerification
              user={formData.address_payload || user}
              isVerified={hasConfirmedAddress(formData.address_payload)}
              onVerified={(address) => setFormData((prev) => ({ ...prev, address_payload: address }))}
            />
          )}
          {needsPhone && (
            <div className="space-y-1.5">
              <Label htmlFor="setup_phone">Phone Number *</Label>
              <Input
                id="setup_phone"
                type="tel"
                autoComplete="tel"
                value={formData.phone}
                onChange={(event) => setFormData((prev) => ({ ...prev, phone: event.target.value }))}
                placeholder="(555) 123-4567"
                className="bg-white"
              />
              {formData.phone && phoneError ? <p className="text-xs text-red-600">{phoneError}</p> : null}
            </div>
          )}

          {!posting && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3 shadow-inner shadow-slate-200/40">
              <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
                <Checkbox
                  checked={formData.terms_accepted}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, terms_accepted: checked === true }))}
                  className="mt-0.5"
                />
                <span>I agree to the Terms of Service</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
                <Checkbox
                  checked={formData.privacy_accepted}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, privacy_accepted: checked === true }))}
                  className="mt-0.5"
                />
                <span>I acknowledge the Privacy Policy</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-slate-700 cursor-pointer">
                <Checkbox
                  checked={formData.community_guidelines_accepted}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, community_guidelines_accepted: checked === true }))}
                  className="mt-0.5"
                />
                <span>I agree to the Community Guidelines</span>
              </label>
              <div className="flex flex-wrap gap-3 text-xs">
                <Link to="/terms" target="_blank" className="font-semibold text-slate-800 underline decoration-slate-300 underline-offset-4 hover:text-[#2C4F4E]">View Terms of Service</Link>
                <Link to="/privacy" target="_blank" className="font-semibold text-slate-800 underline decoration-slate-300 underline-offset-4 hover:text-[#2C4F4E]">View Privacy Policy</Link>
                <Link to="/community-guidelines" target="_blank" className="font-semibold text-slate-800 underline decoration-slate-300 underline-offset-4 hover:text-[#2C4F4E]">View Community Guidelines</Link>
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2 pt-1">
            <Button
              onClick={saveSetup}
              disabled={!requirementsMet || saving}
              className="h-11 w-full rounded-xl bg-slate-950 font-semibold text-white shadow-lg shadow-slate-950/20 transition hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {posting ? "Continue to listing" : "Continue"}
            </Button>
            {posting && (
              <Button variant="outline" disabled={saving} onClick={() => navigate("/", { replace: true })}>
                Back to browsing
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
