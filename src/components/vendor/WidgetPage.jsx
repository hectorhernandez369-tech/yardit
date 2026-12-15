import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { MapContainer, Marker } from "react-leaflet";
import { CheckCircle2, LocateFixed, LockKeyhole, MapPin } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/AuthContext";
import { getVendorMarkerIcon } from "@/components/map/vendorMarkerIcons";
import VendorEventMapboxTileLayer from "@/components/vendor/events/VendorEventMapboxTileLayer";
import { widgetAdmin, useWidgetStop, widgetRequest } from "@/lib/widgetClient";
import { durationChoices, readWidgetTime, nextClosingTime, localClock, HOUR } from "@/lib/widgetTime";
import WidgetDownload from "./WidgetDownload";

const button = "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#123F3C] px-3 py-3 font-bold text-white disabled:opacity-50";
const outline = "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-[#C1D8D3] bg-white px-3 py-3 font-bold text-[#123F3C] disabled:opacity-50";
const clock = time => new Date(time).toLocaleTimeString([], { hour:"numeric", minute:"2-digit" });

function LocationPreview({ point }) {
  return <div className="isolate overflow-hidden rounded-2xl border bg-[#EFF6F2]">
    <MapContainer key={point.lat + "," + point.lng} center={[point.lat,point.lng]} zoom={17}
      zoomControl={false} dragging={false} touchZoom={false} doubleClickZoom={false} scrollWheelZoom={false}
      style={{ height: "190px", width: "100%" }}>
      <VendorEventMapboxTileLayer/>
      <Marker position={[point.lat,point.lng]} icon={getVendorMarkerIcon({})}/>
    </MapContainer>
  </div>;
}

function CheckIn({ search, submit, busy }) {
  const [choice, choose] = useState(() => readWidgetTime(new URLSearchParams(search), Date.now()));
  const [point, setPoint] = useState(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState("");
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  function locate() {
    setPoint(null);
    setProblem("");
    if (!navigator.geolocation) return setProblem("Open this page in Chrome to use your phone’s location.");
    setWorking(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        setPoint({ lat: coords.latitude, lng: coords.longitude, accuracy: Math.round(coords.accuracy), timestamp });
        setWorking(false);
      },
      error => {
        setProblem(error.code === 1 ? "Allow location for Yardit in your browser, then try again." : "Couldn’t find your location. Move outdoors and try again.");
        setWorking(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  }
  const exact = choice.hours === "custom";
  const end = exact ? choice.end : now + choice.hours * HOUR;
  const valid = end > now && end <= now + 4 * HOUR;
  const fresh = point && now - point.timestamp < 120000;
  function confirm() {
    if (!fresh || Date.now() - point.timestamp >= 120000 || !valid || busy) return;
    submit("start", { lat: point.lat, lng: point.lng, confirmed: true, ...(exact ? { endAt: end } : { hours: choice.hours }) });
  }
  return <>
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Starting now</h2>
        {valid && <span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-semibold text-teal-900">Until {clock(end)}</span>}
      </div>
      <div className="flex gap-1.5">
        {[...durationChoices, "custom"].map(h => <button type="button" key={h} aria-pressed={choice.hours === h}
          onClick={() => choose({ hours:h, end: h === "custom" ? choice.end : null })}
          className={"min-h-11 flex-1 rounded-xl border text-sm font-bold " + (choice.hours === h ? "border-[#123F3C] bg-[#123F3C] text-white" : "bg-white")}>
          {h === "custom" ? "Until…" : h+"h"}
        </button>)}
      </div>
      {exact && <label className="flex items-center justify-between text-sm font-bold">Closing time
        <input type="time" className="rounded-lg border bg-white p-2 text-base" value={end ? localClock(end) : ""}
          onChange={event => choose({ hours:"custom", end:nextClosingTime(event.target.value, Date.now()) })}/>
      </label>}
      {!valid && <p role="alert" className="text-sm text-amber-900">Choose a closing time within the next four hours.</p>}
    </div>
    {point && <div className="space-y-2"><LocationPreview point={point}/>
      <p className="text-sm">{fresh ? "Check the pin before confirming. GPS accuracy is about " + point.accuracy + " m." : "Refresh your location to continue."}</p>
    </div>}
    {problem && <p role="alert" className="text-sm text-red-800">{problem}</p>}
    <button type="button" className={point ? outline : button} disabled={working || busy} onClick={locate}>
      <LocateFixed size={19}/>{working ? "Locating…" : point ? "Refresh location" : "Use my location"}
    </button>
    {point && <button type="button" className={button} disabled={!fresh || !valid || busy} onClick={confirm}>
      <MapPin size={19}/>{busy ? "Saving…" : "Confirm private check-in"}</button>}
  </>;
}

function Session({ user, search }) {
  const query = useWidgetStop(user);
  const cache = useQueryClient();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [ended,setEnded] = useState(false);
  const manage = new URLSearchParams(search).get("action") === "manage";
  const stop = query.data?.stop;
  const paused = stop?.status === "paused";
  useEffect(() => {
    if (!stop) return;
    const timer = setTimeout(() => query.refetch(), Math.max(500, stop.end - Date.now() + 200));
    return () => clearTimeout(timer);
  }, [stop?.end,query.refetch]);
  async function submit(action, values = {}) {
    if (busy || (action === "end" && !window.confirm("End this test and remove the pin from your map?"))) return;
    setBusy(true);
    setError("");
    const queryKey = ["vendorWidget",user.id];
    try {
      await cache.cancelQueries({queryKey});
      const next = await widgetRequest(action,values);
      await cache.cancelQueries({queryKey});
      cache.setQueryData(queryKey,next);
      setEnded(action === "end");
    } catch(e) {
      setError(e.message);
      await query.refetch();
    } finally { setBusy(false); }
  }
  if (query.isLoading) return <p role="status">Checking your stop…</p>;
  if (query.isError) return <><p role="alert">{query.error.message}</p><button className={outline} onClick={() => query.refetch()}>Try again</button></>;
  return <>
    <div className="flex gap-2 rounded-xl bg-[#DEF4EF] p-3 text-sm text-[#164943]">
      <LockKeyhole size={17} className="mt-0.5 shrink-0"/>
      <p><strong>Private test.</strong> Only your account sees this pin. No customer alerts or daily check-ins used.</p>
    </div>
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {stop ? <>
      <div className="rounded-2xl border bg-white p-5">
        <div className="flex items-center gap-2 font-bold"><CheckCircle2 size={19}/>{paused ? "Paused · Pin hidden" : "Checked in · Private pin"}</div>
        <p className="mt-2 text-3xl font-bold">Until {clock(stop.end)}</p>
        <p className="mt-1 text-sm text-slate-600">Started {clock(stop.start)}{paused && " · Closing time stays the same"}</p>
      </div>
      {!paused && <Link to="/?widgetTest=1" className={button}><MapPin size={19}/>View on Yardit map</Link>}
      <div className="flex gap-2">
        <button className={paused ? button : outline} disabled={busy} onClick={() => submit(paused ? "resume" : "pause",{id:stop.id})}>{paused ? "Resume" : "Pause"}</button>
        <button className={outline} disabled={busy} onClick={() => submit("end",{id:stop.id})}>End stop</button>
      </div>
    </> : manage || ended ? <>
      <p role="status">{ended ? "Stop ended. Your test pin has been removed." : "You have no active stop."}</p>
      <Link to="/VendorQuickCheckIn?hours=2" className={button}>Start a check-in</Link>
    </> : <CheckIn search={search} submit={submit} busy={busy}/>}
  </>;
}

export default function WidgetPage({ install = false }) {
  const { user,navigateToLogin } = useAuth();
  const { search } = useLocation();
  const manage = new URLSearchParams(search).get("action") === "manage";
  return <main className="min-h-screen bg-[#F9F8F4] px-5 py-8 text-[#123F3C]">
    <div className="mx-auto max-w-md space-y-5">
      <header>
        <Link to="/" className="inline-flex items-center gap-1 text-sm font-bold text-teal-700"><MapPin size={16}/> Yardit</Link>
        <h1 className="mt-3 text-3xl font-black">{install ? "Vendor widget" : manage ? "My stop" : "Quick check-in"}</h1>
      </header>
      {!user?.id ? <><p>Sign in with your Yardit administrator account to test the widget.</p>
        <button className={button} onClick={() => navigateToLogin(window.location.href)}>Sign in to Yardit</button></> :
        !widgetAdmin(user) ? <p role="alert">This test is available to Yardit administrators only.</p> :
        install ? <WidgetDownload user={user}/> : <Session key={user.id+search} user={user} search={search}/>}
      <Link to="/" className="block py-3 text-center text-sm font-bold underline">Back to Yardit</Link>
    </div>
  </main>;
}
