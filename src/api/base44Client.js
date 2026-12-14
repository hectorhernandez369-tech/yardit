import { createClient } from '@base44/sdk';
import { appParams } from '@/lib/app-params';

const { appId, serverUrl, token, functionsVersion } = appParams;

// Only this isolated preview opts in to the project's separate test database.
// Live Yardit and previews of other branches keep the platform's default.
export const isVendorPilotPreview = typeof window !== "undefined" &&
  window.location.hostname === "preview-sandbox--690f554506edf795e5d84121--b-a22ddc5.base44.app";

export const base44 = createClient({
  appId,
  serverUrl,
  token,
  functionsVersion,
  ...(isVendorPilotPreview ? { headers: { "X-Data-Env": "dev" } } : {}),
  requiresAuth: false
});