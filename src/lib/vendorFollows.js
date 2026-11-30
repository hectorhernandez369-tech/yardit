import { base44 } from "@/api/base44Client";

export async function manageVendorFollow(action, fields = {}) {
  const { data } = await base44.functions.invoke("manageVendorFollow", { ...fields, action });
  if (data?.error) throw new Error(data.error);
  const valid = action === "list" ? Array.isArray(data?.subscriptions) : data && "subscription" in data;
  if (!valid) throw new Error("Yardit could not load your vendor preferences.");
  return data;
}
