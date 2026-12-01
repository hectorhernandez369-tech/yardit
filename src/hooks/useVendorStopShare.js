import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { buildVendorStopShare } from "@/lib/vendorStopShare";

export default function useVendorStopShare(pinId, checkInId, { active = true } = {}) {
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
    enabled: hasTarget && active,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    refetchInterval: active ? 10000 : false,
    retry: 1,
  });
  const stop = query.isFetchedAfterMount && !query.isError ? query.data : null;
  const payload = stop ? buildVendorStopShare({ ...stop, origin: window.location.origin }) : null;
  useEffect(() => {
    if (!stop || !active) return;
    // Prepare again before the confirmation expires, without waiting inside a Share click.
    const remaining = Math.min(Date.parse(stop.checkIn?.checkin_end_time), query.dataUpdatedAt + 15000) - Date.now();
    if (remaining <= 0 || !Number.isFinite(remaining)) return;
    const timer = setTimeout(() => tick((value) => value + 1), Math.min(remaining + 1, 2147483647));
    return () => clearTimeout(timer);
  }, [stop, active, query.dataUpdatedAt]);
  const checking = hasTarget && active && (query.isFetching || !query.isFetchedAfterMount);
  const ready = active && !!payload && Date.now() - query.dataUpdatedAt < 15000;
  const error = query.isError ? "We couldn't confirm this stop. Try again before sharing."
    : !checking && !payload ? "This vendor is no longer checked in at this stop. Return to the map for current locations." : "";
  return { stop, payload, checking, ready, error, refresh: query.refetch, confirmedAt: query.dataUpdatedAt };
}
