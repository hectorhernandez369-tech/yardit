import React, { useEffect, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Loader2, MapPin, Search, Store, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { getVendorDisplayName } from "@/lib/vendorAccountIdentity";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function VendorCard({ vendor, isLive }) {
  const name = getVendorDisplayName(vendor) || "Vendor";
  return (
    <li>
      <Link
        to={`/VendorPublicPage?accountId=${encodeURIComponent(vendor.id)}`}
        aria-label={`View ${name} profile`}
        aria-describedby={isLive ? `live-${vendor.id}` : undefined}
        className="group flex h-full min-h-28 items-start gap-3 rounded-2xl border border-[#2C4F4E]/15 bg-white p-4 shadow-sm transition hover:border-[#5DADA5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2C4F4E]"
      >
        <Avatar className="h-14 w-14 rounded-xl border border-[#2C4F4E]/10 sm:h-16 sm:w-16">
          {vendor.business_logo && <AvatarImage src={vendor.business_logo} alt="" className="object-contain" />}
          <AvatarFallback className="rounded-xl bg-[#E9F5F2] text-[#2C4F4E]"><Store aria-hidden="true" /></AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-lg font-bold leading-tight text-[#2C4F4E] group-hover:underline">{name}</h2>
          {vendor.business_category && <p className="mt-1 break-words text-sm font-medium text-slate-600">{vendor.business_category}</p>}
          {vendor.description && <p className="mt-2 line-clamp-2 break-words text-sm text-slate-600">{vendor.description}</p>}
          {isLive && <span id={`live-${vendor.id}`} className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#E0F2E9] px-2 py-1 text-xs font-semibold text-[#205843]">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> Checked in now
          </span>}
        </div>
        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-[#527876]" aria-hidden="true" />
      </Link>
    </li>
  );
}

export default function FindVendors() {
  const [params, setParams] = useSearchParams();
  const searchInput = useRef(null);
  const search = (params.get("q") || "").slice(0, 100);
  const liveOnly = params.get("live") === "1";
  const [query, setQuery] = useState(search.trim());
  const [, refreshClock] = useState(0);

  useEffect(() => {
    if (search.trim() === query) return;
    const timer = setTimeout(() => setQuery(search.trim()), 250);
    return () => clearTimeout(timer);
  }, [search, query]);

  function setFilters(text, live) {
    const next = new URLSearchParams(params);
    if (text) next.set("q", text);
    else next.delete("q");
    if (live) next.set("live", "1");
    else next.delete("live");
    setParams(next, { replace: true, preventScrollReset: true });
  }

  const directory = useInfiniteQuery({
    queryKey: ["publicVendorDirectory", query, liveOnly],
    initialPageParam: null,
    queryFn: async ({ pageParam, signal }) => {
      let cursor = pageParam;
      // A batch can contain only expired stops or non-vendor accounts. Keep
      // scanning until the shopper has something to see or the directory ends.
      const visited = new Set();
      do {
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        visited.add(cursor);
        const { data } = await base44.functions.invoke("getPublicVendorDirectory", { query, liveOnly, cursor });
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

  const now = Date.now();
  const vendors = directory.data?.pages.flatMap((page) => page.vendors) ?? [];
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
  const searching = query !== search.trim();
  const loading = searching || directory.isLoading;
  const noMatches = !loading && !directory.isError && !visible.length && !directory.hasNextPage;

  return (
    <section aria-labelledby="find-vendors-title" className="min-h-[65vh] bg-[#FBFAF7] text-[#2C4F4E]">
      <div className="mx-auto max-w-5xl space-y-5 px-4 pb-28 pt-6 sm:px-6 sm:pt-10">
        <h1 id="find-vendors-title" className="text-3xl font-black tracking-tight sm:text-4xl">Find Vendors</h1>
        <div className="space-y-3">
          <div className="relative max-w-2xl">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden="true" />
            <Input
              ref={searchInput} role="searchbox" aria-label="Search by name or category" placeholder="Search by name or category"
              enterKeyHint="search" maxLength={100} value={search} onChange={(event) => setFilters(event.target.value, liveOnly)}
              className="h-12 rounded-xl border-[#2C4F4E]/25 bg-white pl-11 pr-12"
            />
            {search && <Button variant="ghost" size="icon" aria-label="Clear search" onClick={() => { setFilters("", liveOnly); searchInput.current?.focus(); }} className="absolute right-1 top-1 h-10 w-10 rounded-lg">
              <X aria-hidden="true" />
            </Button>}
          </div>
          <div role="group" aria-label="Vendor availability" className="flex flex-wrap gap-2">
            {[{ label: "All vendors", live: false }, { label: "Checked in now", live: true }].map(({ label, live }) => (
              <Button key={label} variant="outline" aria-pressed={liveOnly === live} onClick={() => setFilters(search, live)}
                className="h-11 rounded-full border-[#2C4F4E]/25 bg-white px-4 text-[#2C4F4E] aria-pressed:border-[#2C4F4E] aria-pressed:bg-[#2C4F4E] aria-pressed:text-white">
                {live && <MapPin aria-hidden="true" />}{label}
              </Button>
            ))}
          </div>
        </div>

        {loading && <p role="status" className="flex items-center gap-2 py-5 text-sm"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />Loading vendors…</p>}
        {!loading && directory.isError && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-4 text-sm">
          {directory.isFetchNextPageError ? "Couldn’t load more vendors." : "Couldn’t load the vendor directory."}
          <Button variant="outline" disabled={directory.isFetching} onClick={() => directory.isFetchNextPageError ? directory.fetchNextPage() : directory.refetch()}>Try again</Button>
        </div>}
        {!loading && visible.length > 0 && <ul aria-label="Vendors" className="grid gap-3 sm:grid-cols-2">
          {visible.map((vendor) => <VendorCard key={vendor.id} vendor={vendor} isLive={Date.parse(vendor.live_until) > now} />)}
        </ul>}
        {noMatches && <div role="status" className="rounded-2xl border border-dashed border-[#2C4F4E]/25 bg-white px-4 py-8 text-center">
          <p className="font-semibold">{query ? "No vendors match your search." : liveOnly ? "No vendors are checked in right now." : "No vendors listed yet."}</p>
          {(query || liveOnly) && <Button variant="link" className="mt-2 h-11 text-[#2C4F4E]" onClick={() => setFilters("", false)}>View all vendors</Button>}
        </div>}
        {!loading && directory.hasNextPage && !directory.isFetchNextPageError && <Button variant="outline" className="h-11 w-full rounded-xl bg-white sm:w-auto"
          disabled={directory.isFetching} onClick={() => directory.fetchNextPage()}>
          {directory.isFetchingNextPage && <Loader2 aria-hidden="true" className="animate-spin" />} Show more vendors
        </Button>}
      </div>
    </section>
  );
}
