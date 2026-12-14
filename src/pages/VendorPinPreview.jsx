import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { MapContainer, Marker, Circle, useMapEvents } from "react-leaflet";
import VendorEventMapboxTileLayer from "@/components/vendor/events/VendorEventMapboxTileLayer";
import L from "leaflet";
import { managePins, refreshVendorPins } from "@/lib/vendorPins";
import { useQueryClient } from "@tanstack/react-query";
import { checkInError } from "../../base44/shared/vendorAccess.ts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ArrowLeft, Loader2, MapPin, Navigation } from "lucide-react";
import { toast } from "sonner";
import { HOUR, localClock, nextClosingTime, readWidgetTime } from "@/lib/vendorQuickCheckIn";
import { safeBack } from "@/utils";

const MAX_DISTANCE_METERS = 106.68;
const TIME_SLOTS = [
  { label: "1 hour", hours: 1 },
  { label: "2 hours", hours: 2 },
  { label: "3 hours", hours: 3 },
  { label: "4 hours", hours: 4 },
  { label: "8 hours", hours: 8 },
  { label: "12 hours", hours: 12 },
];

function createPreviewIcon({ pin, account, animation }) {
  const useLogo = pin?.pin_icon_style === "truck_logo";
  const image = useLogo ? (pin?.pin_logo_url || pin?.pin_icon_url || account?.business_logo) : null;
  const animationCss = animation === "bounce" ? "vendorPreviewBounce 1.2s ease-in-out infinite" : animation === "pulse" ? "vendorPreviewPulse 1.6s ease-in-out infinite" : "none";
  const html = image
    ? `<div style='position:relative;width:46px;height:54px;animation:${animationCss};opacity:0.85;'><img src='${image}' alt='Truck logo' style='width:46px;height:46px;object-fit:contain;filter:drop-shadow(0 4px 8px rgba(0,0,0,.32));'/><div style='position:absolute;left:50%;bottom:0;width:0;height:0;transform:translateX(-50%);border-left:6px solid transparent;border-right:6px solid transparent;border-top:10px solid #2C4F4E;filter:drop-shadow(0 3px 3px rgba(0,0,0,.24));opacity:0.85;'></div></div>`
    : `<div style='width:46px;height:46px;display:flex;align-items:center;justify-content:center;animation:${animationCss};opacity:0.85;'><div style='width:32px;height:32px;border-radius:50% 50% 50% 0;background:#F4A849;border:3px solid #2C4F4E;box-shadow:0 4px 12px rgba(0,0,0,.32);transform:rotate(-45deg);'><div style='width:10px;height:10px;border-radius:9999px;background:#2C4F4E;margin:8px auto 0;'></div></div></div>`;

  return L.divIcon({
    className: "vendor-preview-marker",
    html: `<style>@keyframes vendorPreviewPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.14)}}@keyframes vendorPreviewBounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}</style>${html}`,
    iconSize: [46, 46],
    iconAnchor: [23, 46],
  });
}

function toRadians(value) {
  return (value * Math.PI) / 180;
}

function toDegrees(value) {
  return (value * 180) / Math.PI;
}

function getDistanceMeters(a, b) {
  const earthRadius = 6371000;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function clampToRadius(center, point) {
  const distance = getDistanceMeters(center, point);
  if (distance <= MAX_DISTANCE_METERS) return point;

  const bearing = Math.atan2(
    Math.sin(toRadians(point.lng - center.lng)) * Math.cos(toRadians(point.lat)),
    Math.cos(toRadians(center.lat)) * Math.sin(toRadians(point.lat)) -
      Math.sin(toRadians(center.lat)) * Math.cos(toRadians(point.lat)) * Math.cos(toRadians(point.lng - center.lng))
  );
  const angularDistance = MAX_DISTANCE_METERS / 6371000;
  const lat1 = toRadians(center.lat);
  const lng1 = toRadians(center.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(angularDistance) + Math.cos(lat1) * Math.sin(angularDistance) * Math.cos(bearing));
  const lng2 = lng1 + Math.atan2(Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(lat1), Math.cos(angularDistance) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: toDegrees(lat2), lng: toDegrees(lng2) };
}

function ClickToMove({ gpsLocation, onMove, onMoveEnd }) {
  useMapEvents({
    click(event) {
      const clamped = clampToRadius(gpsLocation, event.latlng);
      onMove(clamped);
      onMoveEnd(clamped);
    },
  });
  return null;
}

function isCurrentCheckIn(item) {
  return ["live", "paused"].includes(item?.status) && Date.parse(item.checkin_end_time) > Date.now();
}

export default function VendorPinPreview() {
  const navigate = useNavigate();
  const params = new URLSearchParams(window.location.search);
  const pinId = params.get("pinId");
  const accountId = params.get("accountId");
  const checkInId = params.get("checkInId");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const client = useQueryClient();
  const [blocked, setBlocked] = useState("");
  const [stops, setStops] = useState([]);
  const [pin, setPin] = useState(null);
  const [account, setAccount] = useState(null);
  const [latestCheckIn, setLatestCheckIn] = useState(null);
  const [gpsLocation, setGpsLocation] = useState(null);
  const [pinLocation, setPinLocation] = useState(null);
  const [suggestedAddress, setSuggestedAddress] = useState("");
  const [displayAddress, setDisplayAddress] = useState("");
  const [displayAddressEdited, setDisplayAddressEdited] = useState(false);
  const [reverseGeocoding, setReverseGeocoding] = useState(false);
  const [gpsMessage, setGpsMessage] = useState("");
  const gpsStarted = React.useRef(false);
  const quick = params.get("widget") === "1";
  const [initialTime] = useState(() => quick ? readWidgetTime(params, Date.now()) : { hours: 4, end: null });
  const [selectedHours, setSelectedHours] = useState(initialTime.hours);
  const [fixedEnd, setFixedEnd] = useState(initialTime.end);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 15000);
    window.addEventListener("focus", tick);
    return () => { clearInterval(timer); window.removeEventListener("focus", tick); };
  }, []);
  const customEndTime = fixedEnd ? localClock(fixedEnd) : "";

  const [iconStyle, setIconStyle] = useState("default");
  const [animationEnabled, setAnimationEnabled] = useState(false);
  const [selectedAnimation, setSelectedAnimation] = useState("pulse");


  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setBlocked("");
    setGpsLocation(null);
    setPinLocation(null);
    const loadData = async () => {
      const { pins, account: profile, checkIns } = await managePins(accountId, "list");
      if (cancelled) return;
      const selected = pins.find(p => p.id === pinId && p.is_active !== false);
      if (!selected) throw new Error("This pin is unavailable.");
      if (!profile?.vendor_profile_public) throw new Error("Publish your business profile before dropping a pin.");
      const activeCheckIn = checkIns.find(item => item.vendor_pin_id === pinId && isCurrentCheckIn(item));
      if (quick && activeCheckIn) {
        navigate("/VendorQuickCheckIn?action=manage", { replace: true });
        return;
      }
      if (checkInId && activeCheckIn?.id !== checkInId) throw new Error("This stop has ended or changed.");
      const now = Date.now();
      const problem = checkInError(profile.vendor_tier || "free", checkIns, now, now, now + 1, !!activeCheckIn);
      if (problem) throw new Error(problem);
      setStops(checkIns);
      setPin(selected);
      setIconStyle(["free", "starter"].includes(profile.vendor_tier || "free") ? "default" : selected.pin_icon_style || "default");
      setAccount(profile);
      setLatestCheckIn(activeCheckIn || null);
      const savedDisplay = activeCheckIn?.checkin_display_address || "";
      const savedGeo = activeCheckIn?.checkin_geocoded_address || activeCheckIn?.suggested_address || "";
      setSuggestedAddress(savedGeo);
      setDisplayAddress(savedDisplay);
      setDisplayAddressEdited(!!savedDisplay);

      if (typeof activeCheckIn?.checkin_latitude === "number" && typeof activeCheckIn?.checkin_longitude === "number") {
        setGpsLocation({ lat: activeCheckIn.checkin_latitude, lng: activeCheckIn.checkin_longitude });
        setPinLocation({ lat: activeCheckIn.checkin_latitude, lng: activeCheckIn.checkin_longitude });
      }

      if (isCurrentCheckIn(activeCheckIn)) {
        setFixedEnd(Date.parse(activeCheckIn.checkin_end_time));
        setSelectedHours("custom");
      }

      if (["pulse", "bounce"].includes(activeCheckIn?.pin_animation)) {
        setAnimationEnabled(true);
        setSelectedAnimation(activeCheckIn.pin_animation);
      }

      setLoading(false);
    };

    loadData().catch(error => {
      if (cancelled) return;
      setBlocked(error.message);
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [pinId, accountId, checkInId, quick, navigate]);

  const reverseGeocode = async (lat, lng) => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&addressdetails=1&namedetails=1`, { signal: AbortSignal.timeout(8000) }
      );
      const data = await res.json();
      if (!data || data.error) return null;
      const a = data.address || {};
      const placeName = data.name || data.namedetails?.name;
      if (placeName) {
        const city = a.city || a.town || a.village || a.county;
        return [placeName, city, a.state].filter(Boolean).join(", ");
      }
      const street = a.house_number && a.road ? `${a.house_number} ${a.road}` : a.road;
      const city = a.city || a.town || a.village || a.county;
      if (street && city) return [street, city, a.state].filter(Boolean).join(", ");
      if (city && a.state) return `${city}, ${a.state}`;
      return null;
    } catch {
      return null;
    }
  };

  const addressSequence = React.useRef(0);
  const manuallyEdited = React.useRef(false);
  const updatePinWithGeocode = async (location) => {
    const generation = ++addressSequence.current;
    setReverseGeocoding(true);
    const found = await reverseGeocode(location.lat, location.lng);
    if (generation !== addressSequence.current) return;
    const suggested = found || (quick ? "" : "Location selected");
    setSuggestedAddress(suggested);
    if (!displayAddressEdited && !manuallyEdited.current) setDisplayAddress(suggested);
    setReverseGeocoding(false);
  };

  const handleCurrentLocation = () => {
    setGpsMessage("");
    if (!navigator.geolocation) {
      setGpsMessage("GPS is unavailable. Open Yardit in a browser with location access.");
      toast.error("Geolocation is not supported by your browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const nextLocation = { lat: position.coords.latitude, lng: position.coords.longitude };
        setGpsLocation(nextLocation);
        setPinLocation(nextLocation);
        updatePinWithGeocode(nextLocation);
      },
      (err) => {
        setGpsMessage(err.code === err.PERMISSION_DENIED
          ? "Location is off. Allow location in your browser, then try again."
          : "Couldn’t get your location. Check your GPS and try again.");
        if (err.code === err.PERMISSION_DENIED) {
          toast.error("Location access denied. Please allow location access in your browser settings, then try again.");
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          toast.error("Location unavailable. Please check your device's location settings.");
        } else {
          toast.error("Could not get your GPS location. Please try again.");
        }
      },
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  useEffect(() => {
    if (!loading && !blocked && !latestCheckIn && account && !gpsStarted.current) {
      gpsStarted.current = true;
      handleCurrentLocation();
    }
  }, [loading, blocked, latestCheckIn, account]);

  const tier = account?.vendor_tier || "free";
  const isFree = tier === "free";
  const originalStart = Date.parse(latestCheckIn?.checkin_start_time);
  const closingAt = time => selectedHours === "custom" ? fixedEnd || NaN
    : (isFree && latestCheckIn ? originalStart : time) + selectedHours * HOUR;
  const endDate = new Date(closingAt(now));
  const validation = latestCheckIn && !isCurrentCheckIn(latestCheckIn)
    ? "This check-in expired. Go back to your dashboard."
    : checkInError(tier, stops, now, latestCheckIn ? originalStart : now, endDate.getTime(), !!latestCheckIn);

  const endTime = endDate.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) +
    (endDate.toDateString() !== new Date(now).toDateString() ? " tomorrow" : "");

  const distanceFeet = gpsLocation && pinLocation ? Math.round(getDistanceMeters(gpsLocation, pinLocation) * 3.28084) : 0;
  const isGrowthPlan = account?.vendor_tier === "growth";
  const previewAnimation = isGrowthPlan && animationEnabled ? selectedAnimation : "none";
  const canUseTruckLogoIcon = !!(pin?.pin_logo_url || pin?.pin_icon_url || account?.business_logo);
  const previewPin = useMemo(() => ({ ...pin, pin_icon_style: iconStyle }), [pin, iconStyle]);
  const previewIcon = useMemo(() => createPreviewIcon({ pin: previewPin, account, animation: previewAnimation }), [previewPin, account, previewAnimation]);

  const handleMarkerDrag = (event) => {
    const next = event.target.getLatLng();
    const clamped = clampToRadius(gpsLocation, next);
    setPinLocation(clamped);
    updatePinWithGeocode(clamped);
  };

  const upgradeToGrowth = () => {
    navigate("/VendorDashboard?tab=tier");
  };

  const startCheckIn = async () => {
    if (!pinLocation || !account || !pin) return toast.error("Set your pin location first.");
    const time = Date.now();
    const closing = closingAt(time);
    const problem = checkInError(tier, stops, time, latestCheckIn ? originalStart : time, closing, !!latestCheckIn);
    if (validation || problem) return toast.error(validation || problem);
    const liveExisting = Boolean(latestCheckIn);
    if (liveExisting && getDistanceMeters(pinLocation, {
      lat: latestCheckIn.checkin_latitude, lng: latestCheckIn.checkin_longitude,
    }) > MAX_DISTANCE_METERS) {
      toast.error("Moving to a new stop? End this check-in on your dashboard, then check in at your new location.", {
        action: { label: "My trucks", onClick: () => navigate("/VendorDashboard?tab=pins") },
      });
      return;
    }
    setSaving(true);
    const payload = {
      ...(!liveExisting && typeof selectedHours === "number" && selectedHours <= 4 ? { durationHours: selectedHours } : {}),
      checkin_latitude: pinLocation.lat,
      checkin_longitude: pinLocation.lng,
      checkin_display_address: displayAddress.trim() || suggestedAddress,
      checkin_end_time: new Date(closing).toISOString(),
      pin_animation: previewAnimation,
    };

    try {
      await managePins(account.id, liveExisting ? "edit" : "start", {
        pinId: pin.id, checkInId: latestCheckIn?.id, iconStyle, values: payload,
      });
      refreshVendorPins(client);
      toast.success(liveExisting ? "Pin updated" : "Pin location is live");
      navigate(quick ? "/VendorQuickCheckIn?action=manage" : "/VendorDashboard?tab=pins&account=" + account.id, { replace: true });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-[#FBFAF7]"><Loader2 className="h-8 w-8 animate-spin text-[#5DADA5]" /></div>;
  }

  if (blocked) return (
    <div className="mx-auto max-w-md space-y-4 p-6">
      <p role="alert">{blocked}</p>
      <Button onClick={() => navigate("/VendorDashboard?tab=pins&account=" + encodeURIComponent(accountId || ""))}>Back to pins</Button>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FBFAF7] p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        {!quick && <Button variant="ghost" onClick={() => safeBack(navigate, "/VendorDashboard?tab=pins")} className="gap-2"><ArrowLeft className="h-4 w-4" /> Back</Button>}

        {quick && <header className="flex items-center justify-between gap-3">
          <div className="min-w-0"><p className="truncate text-sm font-semibold text-teal-700">{account.business_name}</p>
          <h1 className="truncate text-xl font-bold text-[#204947]">{pin.pin_name}</h1></div>
          <Button variant="ghost" onClick={() => navigate("/VendorQuickCheckIn?action=manage", { replace:true })}>Cancel</Button>
        </header>}
        <Card className="rounded-3xl overflow-hidden">
          {!quick && <CardHeader className="bg-[#5DADA5] text-white">
            <CardTitle className="flex items-center gap-2"><MapPin className="h-5 w-5" /> Preview Pin: {pin?.pin_name || "Truck Pin"}</CardTitle>
            <p className="text-sm text-white/80">Move the pin within 350 feet of {latestCheckIn ? "the saved stop" : "your GPS location"}, then choose a closing time.</p>
          </CardHeader>}
          <CardContent className="p-0">
            <div className={quick ? "h-[clamp(170px,30dvh,300px)] bg-slate-100" : "h-[420px] bg-slate-100"}>
              {gpsLocation && pinLocation ? (
                <div className="relative h-full w-full">
                  <MapContainer center={pinLocation} zoom={19} className="h-full w-full" scrollWheelZoom>
                   <VendorEventMapboxTileLayer mapStyle="standard" />
                    <Circle center={gpsLocation} radius={MAX_DISTANCE_METERS} pathOptions={{ color: "#5DADA5", fillColor: "#5DADA5", fillOpacity: 0.12 }} />
                    <Marker position={pinLocation} draggable icon={previewIcon} eventHandlers={{ dragend: handleMarkerDrag }} />
                    <ClickToMove gpsLocation={gpsLocation} onMove={setPinLocation} onMoveEnd={updatePinWithGeocode} />
                  </MapContainer>
                  <Button onClick={handleCurrentLocation} className="absolute right-3 top-3 z-[1000] rounded-full bg-white text-[#2C4F4E] shadow-lg hover:bg-[#F3E6CF]">
                    <Navigation className="h-4 w-4" /> My Location
                  </Button>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center p-6">
                  <Navigation className="h-8 w-8 text-[#5DADA5]" />
                  <p className="text-sm text-slate-600">{gpsMessage || "Waiting for GPS location…"}</p>
                  <Button onClick={handleCurrentLocation}>Use GPS Location</Button>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
          <Card className="rounded-3xl"><CardContent className="p-5 space-y-3">
            {quick ? <div className="space-y-1.5">
              <label htmlFor="quickAddress" className="text-sm font-semibold text-[#204947]">Location customers will see</label>
              <Input id="quickAddress" value={displayAddress} placeholder={reverseGeocoding ? "Looking up address…" : "Venue or street address"}
                onChange={event => { setDisplayAddress(event.target.value); manuallyEdited.current = true; setDisplayAddressEdited(true); }} />
              <p className="text-xs text-slate-600">Check your exact pin. Drag up to 350 feet to adjust.</p>
            </div> : <><div className="rounded-xl border border-[#2C4F4E]/10 bg-[#FBFAF7] p-3 space-y-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Suggested Address</p>
                <p className="text-sm text-slate-700">
                  {reverseGeocoding ? <span className="text-slate-400 italic">Finding address…</span> : (suggestedAddress || "Drop a pin to find address")}
                </p>
              </div>
              <div className="h-px bg-[#2C4F4E]/10" />
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-[#2C4F4E]">Public Display Location</p>
                <Input
                  value={displayAddress}
                  onChange={(e) => { setDisplayAddress(e.target.value); manuallyEdited.current = true; setDisplayAddressEdited(true); }}
                  placeholder="e.g. Main Street Market, Parking Lot B, Front Gate"
                />
                <p className="text-xs text-slate-500">This is what customers will see. Directions still use the map pin.</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Pin adjustment: {distanceFeet} ft / 350 ft max.</p>
            {!["free", "starter"].includes(tier) && <div className="rounded-2xl border p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#2C4F4E]">Use truck logo as map icon</p>
                  <p className="text-xs text-muted-foreground">Uses the logo shape with no background.</p>
                </div>
                <Switch checked={iconStyle === "truck_logo"} disabled={!canUseTruckLogoIcon} onCheckedChange={(checked) => setIconStyle(checked ? "truck_logo" : "default")} />
              </div>
              {!canUseTruckLogoIcon && <p className="text-xs text-muted-foreground">Upload a truck logo first to use this option.</p>}
            </div>}
            {!isFree && <div className={`rounded-2xl border p-4 space-y-3 ${!isGrowthPlan ? "bg-slate-100 opacity-70" : ""}`}>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#2C4F4E]">Animate icon</p>
                  <p className="text-xs text-muted-foreground">Growth plan preview animation</p>
                </div>
                <Switch checked={animationEnabled} disabled={!isGrowthPlan} onCheckedChange={setAnimationEnabled} />
              </div>
              {!isGrowthPlan ? (
                <Button type="button" onClick={upgradeToGrowth} className="w-full rounded-xl bg-[#F4A849] hover:bg-[#E39635] text-[#2C4F4E]">
                  Upgrade to Growth
                </Button>
              ) : animationEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant={selectedAnimation === "pulse" ? "default" : "outline"} onClick={() => setSelectedAnimation("pulse")} className="rounded-xl">Pulsing icon</Button>
                  <Button type="button" variant={selectedAnimation === "bounce" ? "default" : "outline"} onClick={() => setSelectedAnimation("bounce")} className="rounded-xl">Bouncing icon</Button>
                </div>
              )}
            </div>}</>}
          </CardContent></Card>

          <Card className="rounded-3xl"><CardContent className="p-5 space-y-4">
            <div>
              <p className="text-base font-bold text-[#2C4F4E]">{quick && !validation ? "Now – " + endTime : "Time slot"}</p>
              {!quick && <p className="text-xs text-muted-foreground">{validation ? "Select a valid closing time." : "Closes at " + endTime}</p>}
            </div>
            <div className={quick ? "grid grid-cols-4 gap-1" : "grid grid-cols-2 gap-2"}>
              {TIME_SLOTS.filter(slot => !isFree || (slot.hours <= 4 && (!latestCheckIn || originalStart + slot.hours * 3600000 > now))).map((slot) => (
                <Button key={slot.hours} type="button" variant={selectedHours === slot.hours ? "default" : "outline"} onClick={() => setSelectedHours(slot.hours)} className="rounded-xl px-2">
                  {quick ? slot.hours + " hr" : slot.label}
                </Button>
              ))}
              <Button
                type="button"
                variant={selectedHours === "custom" ? "default" : "outline"}
                onClick={() => {
                  setSelectedHours("custom");
                  if (!customEndTime) {
                    setFixedEnd(Math.floor(((isFree && latestCheckIn ? originalStart : Date.now()) + 4 * HOUR) / 60000) * 60000);
                  }
                }}
                className={quick ? "rounded-xl col-span-4" : "rounded-xl col-span-2"}
              >
                Custom end time
              </Button>
            </div>
            {selectedHours === "custom" && (
              <Input type="time" value={customEndTime} aria-label="Closing time" onChange={(e) => setFixedEnd(nextClosingTime(e.target.value, Date.now()))} className="rounded-xl" />
            )}
            {!quick && isFree && <p className="text-sm text-slate-600">One stop per day. The four-hour limit includes pauses and starts at your original check-in.</p>}
            <p className="text-xs text-slate-600">Customers will see this pin’s exact location and the public display address while you’re live.</p>
            {validation && <p role="alert" className="text-sm text-red-700">{validation}</p>}
            <Button onClick={startCheckIn} disabled={saving || !pinLocation || !!validation || reverseGeocoding || (quick && !displayAddress.trim())} className="w-full rounded-xl bg-[#F4A849] hover:bg-[#E39635] text-[#2C4F4E]">
              {saving ? (isCurrentCheckIn(latestCheckIn) ? "Updating..." : "Going live...") : (isCurrentCheckIn(latestCheckIn) ? "Update Now" : quick ? "Confirm check-in" : "Confirm Live Pin")}
            </Button>
          </CardContent></Card>
        </div>
      </div>
    </div>
  );
}