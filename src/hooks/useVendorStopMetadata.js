import { useEffect } from "react";
import { buildVendorStopShare } from "@/lib/vendorStopShare";

export default function useVendorStopMetadata({ pinId, checkInId, stop, unavailable }) {
  useEffect(() => {
    if (!pinId) return;
    const share = stop ? buildVendorStopShare({ ...stop, origin: window.location.origin }) : null;
    const url = new URL("/", window.location.origin);
    url.searchParams.set("vendorPin", pinId);
    if (checkInId) url.searchParams.set("vendorCheckIn", checkInId);
    const title = share?.title || (unavailable ? "This vendor stop has ended | Yardit" : "Vendor location | Yardit");
    const description = share ? `${share.hours} · ${share.address}. View this stop on Yardit.`
      : unavailable ? "This check-in is no longer active. Open Yardit to find current vendor locations."
        : "Check this vendor's current hours and location on Yardit.";
    const logo = stop?.pin?.pin_logo_url || stop?.account?.business_logo;
    const values = { description, "og:title": title, "og:description": description, "og:url": share?.mapUrl || url.href,
      "og:type": "website", "twitter:title": title, "twitter:description": description, "twitter:card": "summary" };
    if (share && logo) Object.assign(values, { "og:image": logo, "twitter:image": logo, "og:image:alt": `${share.name} logo` });
    const originalTitle = document.title;
    document.title = title;
    const restore = Object.entries(values).flatMap(([key, value]) => {
      const existing = [...document.head.querySelectorAll(`meta[property="${key}"], meta[name="${key}"]`)];
      if (!existing.length) {
        const meta = document.createElement("meta");
        meta.setAttribute(key === "description" ? "name" : "property", key);
        meta.content = value;
        document.head.appendChild(meta);
        return [() => meta.remove()];
      }
      return existing.map((meta) => {
        const previous = meta.getAttribute("content");
        meta.content = value;
        return () => previous === null ? meta.removeAttribute("content") : meta.setAttribute("content", previous);
      });
    });
    return () => { document.title = originalTitle; restore.forEach((reset) => reset()); };
  }, [pinId, checkInId, stop, unavailable]);
}
