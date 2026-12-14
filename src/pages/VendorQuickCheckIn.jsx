import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Loader2, MapPin, Pause, Play, Store } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { getUserVendorAccounts } from "@/lib/getUserVendorAccounts";
import { managePins, refreshVendorPins } from "@/lib/vendorPins";
import { previewPath, quickOptions } from "@/lib/vendorQuickCheckIn";

const primary = "w-full rounded-2xl bg-[#F4A849] p-3 text-sm font-bold text-[#163E3C] disabled:opacity-50";
const secondary = "block w-full rounded-2xl border border-slate-200 bg-white p-3 text-center text-sm font-semibold text-[#244E4B]";
const clock = time => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function CurrentStop({ item, reload }) {
  const { account, pin, active } = item;
  const paused = active.status === "paused";
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const client = useQueryClient();
  async function update(action) {
    if (busy) return;
    if (action === "ended" && !window.confirm(account.vendor_tier === "free"
      ? "End this stop? Your free check-in for this day will stay used. Pause if you plan to return."
      : "End this stop and remove your live pin?")) return;
    setBusy(true);
    setMessage("");
    try {
      await managePins(account.id, action, { pinId: pin.id, checkInId: active.id });
      refreshVendorPins(client);
    } catch (error) {
      setMessage(error.message);
    } finally {
      await reload();
      setBusy(false);
    }
  }
  return <section className="space-y-3 rounded-3xl border bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between gap-2">
      <h2 className="min-w-0 truncate text-lg font-bold">{pin.pin_name}</h2>
      <span className="shrink-0 rounded-full bg-teal-50 px-3 py-1 text-sm font-bold text-teal-800">
        {paused ? "Paused" : account.vendor_profile_public === false ? "Hidden" : "Live"}
      </span>
    </div>
    <p className="text-2xl font-black">Until {clock(active.checkin_end_time)}</p>
    <p className="text-sm text-slate-600">{active.checkin_display_address || "Current stop"} · Started {clock(active.checkin_start_time)}</p>
    {paused && <p className="text-sm">Your closing time stays the same while paused.</p>}
    {message && <p role="alert" className="text-sm text-red-700">{message}</p>}
    <div className="flex gap-2">
      <button disabled={busy} className={primary} onClick={() => update(paused ? "live" : "paused")}>
        {paused ? <Play className="mr-1 inline h-4 w-4" /> : <Pause className="mr-1 inline h-4 w-4" />}
        {paused ? "Resume" : "Pause"}
      </button>
      <button disabled={busy} className={secondary} onClick={() => update("ended")}>End stop</button>
    </div>
    <Link className={secondary} to={"/VendorPinPreview?" + new URLSearchParams({
      accountId: account.id, pinId: pin.id, checkInId: active.id
    })}>Edit pin or closing time</Link>
  </section>;
}

export default function VendorQuickCheckIn() {
  const navigate = useNavigate();
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  const manage = params.get("action") === "manage";
  const auth = useQuery({ queryKey: ["widgetUser"], retry: false, gcTime: 0, queryFn: async () =>
    (await base44.auth.isAuthenticated()) ? base44.auth.me() : null });
  const accounts = useQuery({
    queryKey: ["widgetAccounts", auth.data?.id], enabled: !!auth.data?.id, gcTime: 0,
    retry: 1, refetchInterval: 30000, refetchOnWindowFocus: "always",
    queryFn: async () => {
      const list = await getUserVendorAccounts(auth.data, { organizerType: "vendor_event" });
      return Promise.all(list.filter(a => !a.is_internal_admin_vendor && !a.is_demo_vendor)
        .map(account => managePins(account.id, "list")));
    },
  });
  const now = Date.now();
  const items = quickOptions(accounts.data || [], now);
  const heading = manage || items.some(item => item.active) ? "My stop" : "Quick check-in";
  const failed = auth.isError || accounts.isError;
  const path = !failed && !manage && items.length === 1 ? previewPath(items[0], params, now) : null;
  useEffect(() => {
    if (path) navigate(path, { replace: true });
  }, [path, navigate]);

  function content() {
    if (failed) return <><p>Couldn’t load your vendor account.</p>
      <button className={secondary} onClick={() => (auth.isError ? auth : accounts).refetch()}>Try again</button></>;
    if (path || auth.isLoading || accounts.isLoading) return <Loader2 aria-label="Loading" className="mx-auto animate-spin" />;
    if (!auth.data?.id) return <><p>Sign in with your Yardit vendor account to continue.</p>
      <button className={primary} onClick={() => base44.auth.redirectToLogin(window.location.href)}>Sign in to Yardit</button></>;
    if (!items.length) return <><p>Set up your vendor profile and first pin to use quick check-in.</p>
      <Link className={secondary} to="/VendorSignup?organizer=vendor_event&mode=add">Set up a vendor</Link></>;
    return items.map(item => {
      const { account, pin, active, problem } = item;
      const dashboard = "/VendorDashboard?" + new URLSearchParams({ account: account.id,
        tab: account.vendor_profile_public === false ? "profile" : "pins" });
      return <div className="space-y-2" key={account.id + ":" + (pin?.id || "setup")}>
        <p className="flex items-center gap-2 text-sm font-semibold text-slate-600">
          <Store size={16} />{account.business_name}
        </p>
        {active ? <CurrentStop key={active.id} item={item} reload={accounts.refetch} /> :
          <Link className={secondary + " flex items-center gap-3 text-left"} to={previewPath(item, params, now) || dashboard}>
            <MapPin className="shrink-0" size={20} />
            <span className="flex-1">{pin?.pin_name || "Finish setup"}
              <span className="mt-1 block text-xs font-normal text-slate-600">{problem || "Check in now"}</span>
            </span><ChevronRight size={18} />
          </Link>}
      </div>;
    });
  }

  return <main className="min-h-screen bg-[#FBFAF7] p-4 text-[#204947]">
    <div className="mx-auto max-w-md space-y-5 pt-6">
      <div><p className="text-sm font-bold text-teal-700">Yardit · Vendor</p>
        <h1 className="mt-1 text-3xl font-black">{heading}</h1></div>
      {content()}
      {auth.data?.id && <Link className="block py-3 text-center text-sm font-semibold underline" to="/VendorDashboard?tab=pins">Vendor dashboard</Link>}
    </div>
  </main>;
}
