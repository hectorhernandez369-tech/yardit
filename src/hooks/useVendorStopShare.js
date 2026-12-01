import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { buildVendorStopShare } from "@/lib/vendorStopShare";

export default function useVendorStopShare(pinId, checkInId) {
  const [, tick] = useState(0);
  const hasTarget = !!pinId && !!checkInId;
  const query = useQuery({
    queryKey: ["vendorStopShare", pinId, checkInId],
    queryFn: async () => {
      const response = await base44.functions.invoke("getPublicMapData", {
        vendorPinId: pinId, vendorCheckInId: checkInId,
      });
      const current = response.data?.vendorPin;
      return current?.pin?.id === pinId && current?.checkIn?.id === checkInId ? current : null;
    },
    enabled: hasTarget,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: 15000,
    retry: 1,
  });
  const stop = query.isFetchedAfterMount && !query.isError ? query.data : null;
  const payload = stop ? buildVendorStopShare({ ...stop, origin: window.location.origin }) : null;
  useEffect(() => {
    if (!stop) return;
    const remaining = Date.parse(stop.checkIn?.checkin_end_time) - Date.now();
    if (remaining <= 0 || !Number.isFinite(remaining)) return;
    const timer = setTimeout(() => tick((value) => value + 1), Math.min(remaining + 1, 2147483647));
    return () => clearTimeout(timer);
  }, [stop]);
  const checking = hasTarget && (query.isFetching || !query.isFetchedAfterMount);
  const error = query.isError ? "We couldn't confirm this stop. Try again before sharing."
    : !checking && !payload ? "This vendor is no longer checked in at this stop. Return to the map for current locations." : "";
  return { stop, payload, checking, error, refresh: query.refetch, confirmedAt: query.dataUpdatedAt };
}
