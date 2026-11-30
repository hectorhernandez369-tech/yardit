import React from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Store } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { PUSH_RADIUS_OPTIONS } from "@/lib/pushNotifications";
import { manageVendorFollow } from "@/lib/vendorFollows";

export default function VendorSubscriptionManager({ user }) {
  const queryClient = useQueryClient();
  const listKey = ["vendorFollows", user?.id];
  const list = useInfiniteQuery({
    queryKey: listKey,
    enabled: !!user?.id,
    initialPageParam: null,
    queryFn: async ({ pageParam }) => {
      const { subscriptions, next_cursor } = await manageVendorFollow("list", { cursor: pageParam });
      let accounts = [];
      if (subscriptions.length) {
        const response = await base44.functions.invoke("getPublicVendorAccounts", {
          accountIds: subscriptions.map((item) => item.vendor_account_id),
        });
        accounts = response.data.accounts;
      }
      const byId = new Map(accounts.map((account) => [account.id, account]));
      return {
        items: subscriptions.map((sub) => ({ ...sub, account: byId.get(sub.vendor_account_id) })),
        nextCursor: next_cursor,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const update = useMutation({
    mutationFn: ({ action, id, ...fields }) => manageVendorFollow(action, { vendor_account_id: id, ...fields }),
    onSuccess: async (data, { id }) => {
      queryClient.setQueryData(["vendorFollow", user.id, id], data.subscription);
      await queryClient.invalidateQueries({ queryKey: listKey });
    },
    onError: () => toast.error("Couldn’t update your preference. Please try again."),
  });

  if (list.isLoading) return <p role="status" className="text-sm text-slate-600">Loading vendors you follow…</p>;
  const items = list.data?.pages.flatMap((page) => page.items) || [];
  return (
    <div className="space-y-3">
      {list.isError && <div className="flex items-center gap-2 text-sm" role="alert">
        Couldn’t load your vendors.
        <Button size="sm" variant="outline" onClick={() => list.isFetchNextPageError ? list.fetchNextPage() : list.refetch()}>Try again</Button>
      </div>}
      {!items.length && !list.isError && <p className="text-sm text-slate-600">Tap Follow on a vendor’s page to save it here.</p>}
      {items.map(({ account, vendor_account_id: id, subscription_enabled: alerts, radius_miles, area_label }) => {
        const name = account?.vendor_display_name || account?.business_name || "Unavailable vendor";
        const profile = `/VendorPublicPage?accountId=${encodeURIComponent(id)}`;
        const busy = update.isPending;
        return (
          <div key={id} className="flex flex-col gap-2 rounded-xl border bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              {account?.business_logo
                ? <img src={account.business_logo} alt="" className="h-10 w-10 rounded-full object-cover" />
                : <Store aria-hidden="true" className="h-8 w-8 shrink-0 text-[#2C4F4E]" />}
              <div className="min-w-0">
                {account ? <Link to={profile} className="break-words font-semibold text-[#2C4F4E] underline">{name}</Link> : <p>{name}</p>}
                <p className="text-xs text-slate-600">{alerts ? `Alerts within ${radius_miles} mi of ${area_label || "your saved area"}` : "Nearby alerts off"}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {alerts && account && <>
                <select aria-label={`Alert distance for ${name}`} disabled={busy} value={radius_miles} onChange={(event) => update.mutate({ action: "set_alerts", id, subscription_enabled: true, radius_miles: Number(event.target.value) })} className="min-h-10 rounded-lg border px-2 text-sm">
                  {PUSH_RADIUS_OPTIONS.map((miles) => <option key={miles} value={miles}>{miles} mi</option>)}
                </select>
                <Button variant="outline" disabled={busy} onClick={() => update.mutate({ action: "set_alerts", id, subscription_enabled: false })}>Turn off alerts</Button>
              </>}
              <Button variant="ghost" disabled={busy} onClick={() => update.mutate({ action: "unfollow", id })}>Unfollow</Button>
            </div>
          </div>
        );
      })}
      {list.hasNextPage && !list.isFetchNextPageError && <Button variant="outline" disabled={list.isFetching} onClick={() => list.fetchNextPage()}>Show more vendors</Button>}
    </div>
  );
}
