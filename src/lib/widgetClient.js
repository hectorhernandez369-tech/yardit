import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";

export function widgetAdmin(user) {
  return !!user?.id && ["master", "super_master", "admin"].includes(user.role);
}

export async function widgetRequest(action, input = {}) {
  try {
    const { data } = await base44.functions.invoke("vendorWidget", { ...input, action });
    if (data?.ok !== true) throw new Error(data?.error || "Couldn’t reach Yardit.");
    return data;
  } catch (error) {
    throw new Error(error.response?.data?.error || error.data?.error || error.message || "Try again.");
  }
}

export function useWidgetStop(user) {
  return useQuery({
    queryKey: ["vendorWidget", user?.id],
    queryFn: () => widgetRequest("status"),
    enabled: widgetAdmin(user),
    refetchInterval: query => query.state.data?.stop ? 15000 : 60000,
    staleTime: 0,
    gcTime: 0,
    retry: 1,
    refetchOnWindowFocus: "always",
  });
}

export async function downloadPackage() {
  const { apk, digest } = await widgetRequest("download");
  const bytes = Uint8Array.from(atob(apk), v => v.charCodeAt(0));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  if (Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, "0")).join("") !== digest) {
    throw new Error("The download was incomplete. Try again.");
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.android.package-archive" }));
  link.download = "Yardit_Vendor_0.5.apk";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
