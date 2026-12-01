import { useEffect, useState } from "react";
import { isCurrentVendorStop } from "@/lib/vendorStopShare";

export default function useCurrentVendorStops({ account, pins = [], checkIns = [] }) {
  const [clock, tick] = useState(0);
  useEffect(() => {
    const now = Date.now();
    const boundaries = checkIns.flatMap((item) => [Date.parse(item.checkin_start_time), Date.parse(item.checkin_end_time)])
      .filter((time) => Number.isFinite(time) && time > now);
    if (!boundaries.length) return;
    const timer = setTimeout(() => tick((value) => value + 1), Math.min(Math.min(...boundaries) - now + 1, 2147483647));
    return () => clearTimeout(timer);
  }, [checkIns, clock]);
  return checkIns.filter((checkIn) => isCurrentVendorStop({
    account, checkIn, pin: pins.find((pin) => pin.id === checkIn.vendor_pin_id),
  }));
}
