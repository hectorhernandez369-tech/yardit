import { base44 } from "@/api/base44Client";

export async function flyerRequest(action, values = {}) {
  try {
    const { data } = await base44.functions.invoke("vendorFlyer", { ...values, action });
    if (!data?.ok) throw new Error(data?.error || "Yardit could not confirm that request.");
    return data;
  } catch (e) {
    throw new Error(e.response?.data?.error || e.data?.error || e.message || "Check your connection and try again.");
  }
}

const key = "yardit.vendor.flyer";
export function rememberCode(code) {
  try {
    if (!code) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify({code, until:Date.now()+15*60000}));
  } catch { /* A private browser may require re-entering the code. */ }
}
export function recoverCode() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || "null");
    if (saved?.until > Date.now() && /^\d{6}$/.test(saved.code)) return saved.code;
    rememberCode("");
  } catch { /* Session storage disabled. */ }
  return "";
}
