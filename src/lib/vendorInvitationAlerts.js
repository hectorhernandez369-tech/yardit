import {base44} from "@/api/base44Client";
import {toast} from "sonner";

// The invitation/application has already been saved. Retry only the idempotent
// notification request, never the form that created the invitation.
export async function notifyVendorInvitation(source, id) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await base44.functions.invoke("notifyVendorInvitation", {source, id});
      if ((response?.data ?? response)?.queued) return true;
    } catch (error) {
      if ([401,403].includes(error?.response?.status)) break;
    }
  }
  toast.warning("Saved, but the notification could not be queued.", {
    id:"vendor-alert-unavailable",
    action:{label:"Retry alert", onClick:() => notifyVendorInvitation(source, id)},
  });
  return false;
}
