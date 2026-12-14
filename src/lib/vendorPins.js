import { base44 } from "@/api/base44Client";
import { useQuery } from "@tanstack/react-query";

export async function managePins(accountId, action, options = {}) {
  try {
    const { data } = await base44.functions.invoke("manageVendorPins", { accountId, action, ...options });
    if (data?.error) throw new Error(data.error);
    return data;
  } catch (error) {
    throw new Error(error?.response?.data?.error || error.message || "Could not update this pin.");
  }
}

export function useVendorPins(accountId, userId) {
  return useQuery({
    queryKey: ["vendorPins", accountId, userId],
    queryFn: () => managePins(accountId, "list"),
    enabled: !!accountId,
    refetchInterval: 30000,
    refetchOnWindowFocus: "always",
    staleTime: 5000,
  });
}

export function refreshVendorPins(client) {
  for (const key of ["vendorPins", "publicMapData", "vendorMapData", "publicVendorAccount", "publicVendorDirectory", "vendorPinLink"]) {
    client.invalidateQueries({ queryKey: [key] });
  }
}
