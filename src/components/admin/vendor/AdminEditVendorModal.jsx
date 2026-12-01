import React, { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { base44 } from "@/api/base44Client";
import { toast } from "sonner";
import { Loader2, Upload } from "lucide-react";

import { formatAccountType } from "./accountTypeLabels";

const normalizeAccountType = (value) => value || "vendor";

export default function AdminEditVendorModal({ open, onClose, account, adminUser, onSaved }) {
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [confirmAccountTypeChangeOpen, setConfirmAccountTypeChangeOpen] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef(null);

  useEffect(() => {
    if (account) setForm({ ...account, organization_type: normalizeAccountType(account.organization_type) });
  }, [account]);

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const uploadLogo = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true);
    const { file_url } = await base44.integrations.Core.UploadFile({ file });
    update("business_logo", file_url);
    setUploadingLogo(false);
    toast.success("Logo uploaded. Click Save Changes to publish it.");
    event.target.value = "";
  };

  const oldOrganizationType = normalizeAccountType(account?.organization_type);
  const newOrganizationType = normalizeAccountType(form.organization_type);
  const typeChanged = oldOrganizationType !== newOrganizationType;
  const typeOnly = typeChanged && Object.keys(form).every(
    (key) => key === "organization_type" || form[key] === account?.[key]
  );

  const handleSave = async () => {
    if (!typeOnly && (!form.business_name?.trim() || !form.owner_email?.trim())) {
      toast.error("Business name and owner email are required.");
      return;
    }

    if (typeChanged) {
      setConfirmAccountTypeChangeOpen(true);
      return;
    }

    await saveChanges();
  };

  const saveChanges = async () => {
    setSaving(true);
    const businessAddress = [
      form.business_street_address,
      form.business_city,
      form.business_state,
      form.business_zip_code,
    ].filter(Boolean).join(", ");

    const payload = typeOnly ? { organization_type: newOrganizationType } : {
      business_name: form.business_name.trim(),
      vendor_display_name: form.vendor_display_name || form.business_name.trim(),
      legal_business_name: form.legal_business_name || form.business_name.trim(),
      business_category: form.business_category,
      organization_type: normalizeAccountType(form.organization_type),
      business_logo: form.business_logo,
      owner_name: form.owner_name,
      owner_email: form.owner_email.trim(),
      owner_user_id: account?.owner_user_id === account?.owner_email ? form.owner_email.trim() : account?.owner_user_id,
      phone: form.phone,
      business_phone: form.phone,
      email: form.email,
      website: form.website,
      description: form.description,
      business_street_address: form.business_street_address,
      business_city: form.business_city,
      business_state: form.business_state,
      business_zip_code: form.business_zip_code,
      business_address: businessAddress,
      location: businessAddress || form.location,
      ...(form.vendor_tier !== account?.vendor_tier && { vendor_tier: form.vendor_tier }),
      ...(form.subscription_status !== account?.subscription_status && { subscription_status: form.subscription_status }),
      vendor_setup_status: form.vendor_setup_status || "setup_required",
      is_active: form.is_active !== false,
    };

    try {
      await base44.entities.VendorAccount.update(account.id, payload);
    } catch {
      setSaving(false);
      toast.error("Could not save the account changes. Please try again.");
      return;
    }

    if (typeChanged) {
      await base44.entities.AdminAuditLog.create({
        user_id: adminUser?.id,
        admin_employee_id: adminUser?.employee_id || adminUser?.email || adminUser?.id || "unknown",
        action_type: "admin_updated_vendor_account_type",
        target_type: "VendorAccount",
        target_id: account.id,
        success: true,
        metadata: JSON.stringify({
          vendor_account_id: account.id,
          old_organization_type: oldOrganizationType,
          new_organization_type: newOrganizationType,
          updated_by_admin_email: adminUser?.email || null,
          updated_at: new Date().toISOString(),
        }),
      }).catch(() => toast.warning("Account updated, but the audit entry could not be saved."));
    }

    toast.success("Account updated");
    setSaving(false);
    await onSaved?.();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>Edit Business Account</DialogTitle>
          <p className="text-sm text-slate-500">Manage the business profile and account settings.</p>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-3 rounded-2xl border bg-slate-50 p-3 sm:col-span-2 sm:flex-row sm:items-center">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border bg-white">
              {form.business_logo ? (
                <img src={form.business_logo} alt="Business logo" className="h-full w-full object-cover" />
              ) : (
                <Upload className="h-6 w-6 text-slate-400" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <Label>Business Logo</Label>
              <p className="text-xs text-slate-500">Upload a logo for this vendor account.</p>
              <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={uploadLogo} />
              <Button type="button" variant="outline" onClick={() => logoInputRef.current?.click()} disabled={uploadingLogo} className="gap-2">
                {uploadingLogo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {uploadingLogo ? "Uploading..." : "Upload Logo"}
              </Button>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Business Name *</Label>
            <Input value={form.business_name || ""} onChange={(e) => update("business_name", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Account Type</Label>
            <Select value={normalizeAccountType(form.organization_type)} onValueChange={(value) => update("organization_type", value)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="vendor">Vendor</SelectItem>
                <SelectItem value="event_organizer">Event Organizer</SelectItem>
                {!["vendor", "event_organizer"].includes(oldOrganizationType) && (
                  <SelectItem value={oldOrganizationType}>{formatAccountType(oldOrganizationType)} (current)</SelectItem>
                )}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Public Display Name</Label>
            <Input value={form.vendor_display_name || ""} onChange={(e) => update("vendor_display_name", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Legal Business Name</Label>
            <Input value={form.legal_business_name || ""} onChange={(e) => update("legal_business_name", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Business Category</Label>
            <Input value={form.business_category || ""} onChange={(e) => update("business_category", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Owner Name</Label>
            <Input value={form.owner_name || ""} onChange={(e) => update("owner_name", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Owner Email *</Label>
            <Input type="email" value={form.owner_email || ""} onChange={(e) => update("owner_email", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Public Phone</Label>
            <Input value={form.phone || ""} onChange={(e) => update("phone", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Public Email</Label>
            <Input type="email" value={form.email || ""} onChange={(e) => update("email", e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Website</Label>
            <Input value={form.website || ""} onChange={(e) => update("website", e.target.value)} />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Street Address</Label>
            <Input value={form.business_street_address || ""} onChange={(e) => update("business_street_address", e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>City</Label>
            <Input value={form.business_city || ""} onChange={(e) => update("business_city", e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>State</Label>
              <Input value={form.business_state || ""} onChange={(e) => update("business_state", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>ZIP</Label>
              <Input value={form.business_zip_code || ""} onChange={(e) => update("business_zip_code", e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Vendor Tier</Label>
            <Select value={form.vendor_tier || "free"} onValueChange={(value) => update("vendor_tier", value)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="free">Free</SelectItem>
                <SelectItem value="starter">Starter</SelectItem>
                <SelectItem value="pro">Pro</SelectItem>
                <SelectItem value="growth">Growth</SelectItem>
                <SelectItem value="event_organizer">Event Organizer</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Subscription Status</Label>
            <Select value={form.subscription_status || "active"} onValueChange={(value) => update("subscription_status", value)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="trialing">Trialing</SelectItem>
                <SelectItem value="past_due">Past Due</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
                <SelectItem value="canceled">Canceled</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Setup Status</Label>
            <Select value={form.vendor_setup_status || "setup_required"} onValueChange={(value) => update("vendor_setup_status", value)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="setup_required">Setup Required</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="complete">Complete</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Account Status</Label>
            <Select value={form.is_active === false ? "inactive" : "active"} onValueChange={(value) => update("is_active", value === "active")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Description</Label>
            <Textarea value={form.description || ""} onChange={(e) => update("description", e.target.value)} className="min-h-28" />
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving} className="flex-1">Cancel</Button>
          <Button onClick={handleSave} disabled={saving} className="flex-1 bg-[#2C4F4E] text-white hover:bg-[#3d6b6a]">
            {saving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Saving...</> : "Save Changes"}
          </Button>
        </div>

        <AlertDialog open={confirmAccountTypeChangeOpen} onOpenChange={setConfirmAccountTypeChangeOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Change Account Type?</AlertDialogTitle>
              <AlertDialogDescription>
                Change {form.business_name || "this account"} from {formatAccountType(oldOrganizationType)} to {formatAccountType(newOrganizationType)}?
                The account keeps its ID, memberships, and linked events.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={saveChanges} disabled={saving} className="bg-[#2C4F4E] text-white hover:bg-[#3d6b6a]">
                Continue
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}