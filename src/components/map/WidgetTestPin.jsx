import { useEffect, useRef, useState } from "react";
import { Marker, Popup, useMap } from "react-leaflet";
import { Link } from "react-router-dom";
import { getVendorMarkerIcon } from "./vendorMarkerIcons";
import { useWidgetStop } from "@/lib/widgetClient";

// A separate layer prevents test stops from entering searches, shares, and routes.
export default function WidgetTestPin({ user, focus }) {
  const map = useMap();
  const marker = useRef(null);
  const focused = useRef(null);
  const { data, isError } = useWidgetStop(user);
  const stop = data?.stop;
  const [now, setNow] = useState(Date.now);
  const visible = !isError && stop?.status === "live" && stop.end > now;
  useEffect(() => {
    if (!stop) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, stop.end - Date.now() + 10));
    const tick = () => setNow(Date.now());
    window.addEventListener("focus", tick);
    return () => {
      window.removeEventListener("focus", tick);
      clearTimeout(timer);
    };
  }, [stop?.end]);
  useEffect(() => {
    if (!focus || !visible || focused.current === stop.id) return;
    const frame = requestAnimationFrame(() => {
      map.setView([stop.lat, stop.lng], 17, { animate:false });
      marker.current?.openPopup();
      focused.current = stop.id;
    });
    return () => cancelAnimationFrame(frame);
  }, [focus, visible, stop, map]);
  if (!visible) return null;
  return <Marker ref={marker} position={[stop.lat,stop.lng]} zIndexOffset={900}
    title="My private test pin" icon={getVendorMarkerIcon({ selected:true })}>
    <Popup>
      <div className="space-y-2 p-1 text-[#123F3C]">
        <div className="text-xs font-bold uppercase tracking-wider text-teal-700">Only you can see this</div>
        <div className="text-lg font-bold">{stop.businessName || "Vendor test pin"}</div>
        <div>Here until {new Date(stop.end).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"})}</div>
        <Link to="/VendorQuickCheckIn?action=manage" className="inline-block py-2 font-bold underline">Manage my stop</Link>
      </div>
    </Popup>
  </Marker>;
}
