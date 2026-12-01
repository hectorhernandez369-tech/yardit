import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";

export function vendorDirectoryUrl(query, liveOnly) {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  if (liveOnly) params.set("live", "1");
  return params.size ? `/vendors?${params}` : "/vendors";
}

export default function usePublicVendorDirectory(search, liveOnly, enabled = true, includeOrganizers = false) {
  // The shared map input also accepts addresses, which can exceed the directory's search limit.
  const text = search.trim().slice(0, 100);
  const [query, setQuery] = useState(text);
  const [, refreshClock] = useState(0);

  useEffect(() => {
    if (!enabled || text === query) return;
    const timer = setTimeout(() => setQuery(text), 250);
    return () => clearTimeout(timer);
  }, [enabled, text, query]);

  const searching = text !== query;
  const directory = useInfiniteQuery({
    queryKey: ["publicVendorDirectory", query, liveOnly, includeOrganizers],
    initialPageParam: null,
    enabled: enabled && !searching,
    queryFn: async ({ pageParam, signal }) => {
      let cursor = pageParam;
      const visited = new Set();
      do {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        visited.add(cursor);
        const { data } = await base44.functions.invoke("getPublicVendorDirectory", { query, liveOnly, cursor, includeOrganizers });
        if (!Array.isArray(data?.vendors)) throw new Error("Could not load vendors");
        if (!data.next_cursor || data.vendors.length > 0) return data;
        cursor = data.next_cursor;
      } while (!visited.has(cursor));
      throw new Error("Could not load the next page");
    },
    getNextPageParam: (page) => page.next_cursor ?? undefined,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const lastPage = directory.data?.pages.at(-1);
  const moreNames = enabled && !searching && includeOrganizers && lastPage?.more_name_matches === true && directory.hasNextPage;
  useEffect(() => {
    if (moreNames && !directory.isFetching && !directory.isFetchNextPageError) {
      directory.fetchNextPage({ cancelRefetch: false });
    }
  }, [moreNames, directory.isFetching, directory.isFetchNextPageError, directory.fetchNextPage]);

  const now = Date.now();
  const vendors = (enabled && !searching && directory.data?.pages.flatMap((page) => page.vendors)) || [];
  const nextExpiry = vendors.reduce((soonest, vendor) => {
    const until = Date.parse(vendor.live_until);
    return until > now ? Math.min(soonest, until) : soonest;
  }, Infinity);
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(() => refreshClock((clock) => clock + 1), Math.max(0, Math.min(nextExpiry - Date.now() + 1, 2147483647)));
    return () => clearTimeout(timer);
  }, [nextExpiry]);

  const visible = liveOnly ? vendors.filter((vendor) => Date.parse(vendor.live_until) > now) : vendors;
  return { directory, visible, query, now, loadingNames: moreNames && !directory.isFetchNextPageError, loading: enabled && (searching || directory.isLoading) };
}
