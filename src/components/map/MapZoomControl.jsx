import React from "react";
import { useMap } from "react-leaflet";
import { Crosshair, Loader2, Briefcase } from "lucide-react";

export default function MapZoomControl({ onMyLocation, isLocating, locationError, onTravel, travelMode }) {
  const map = useMap();

  const btnBase =
    "w-9 h-9 bg-[#5DADA5] hover:bg-[#4A9B93] active:bg-[#3A8981] flex items-center justify-center text-white transition-colors disabled:opacity-50";

  return (
    <div
      className="absolute top-3 left-3 z-[400] flex flex-col shadow-md rounded-lg overflow-hidden border-2 border-[#2C4F4E]"
      style={{ pointerEvents: "auto" }}
    >
      <button
        onClick={() => map.zoomIn()}
        className={`${btnBase} text-lg font-bold border-b-2 border-[#2C4F4E]`}
        title="Zoom in"
      >
        +
      </button>
      <button
        onClick={() => map.zoomOut()}
        className={`${btnBase} text-lg font-bold border-b-2 border-[#2C4F4E]`}
        title="Zoom out"
      >
        −
      </button>
      <button
        onClick={onMyLocation}
        disabled={isLocating || !!locationError}
        className={btnBase}
        title={locationError ? "Location unavailable" : "My Location"}
      >
        {isLocating ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Crosshair className="w-4 h-4" />
        )}
      </button>
      {onTravel && <button type="button" onClick={onTravel} aria-pressed={travelMode}
        title="Travel Mode" aria-label="Travel Mode"
        className={btnBase + " border-t-2 border-[#2C4F4E]"}
        style={travelMode ? { backgroundColor: "#123c39" } : undefined}>
        <Briefcase size={17} />
      </button>}
    </div>
  );
}