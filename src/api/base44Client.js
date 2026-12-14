import { createClient } from '@base44/sdk';
import { appParams } from '@/lib/app-params';

const { appId, serverUrl, token, functionsVersion } = appParams;

// This pilot is available in the branch editor and its saved preview.
// A published build keeps the normal Yardit data environment.
const host = typeof window === "undefined" ? "" : window.location.hostname;
export const isVendorPilotPreview = host === "preview-sandbox--690f554506edf795e5d84121--b-a22ddc5.base44.app" ||
  (host.startsWith("checkpoint--690f554506edf795e5d84121--") && host.endsWith(".base44.app"));

export const base44 = createClient({
  appId,
  serverUrl,
  token,
  functionsVersion,
  ...(isVendorPilotPreview ? { headers: { "X-Data-Env": "dev" } } : {}),
  requiresAuth: false
});