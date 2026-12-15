import { useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { downloadPackage, widgetRequest } from "@/lib/widgetClient";

export default function WidgetDownload({user}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const query = new URLSearchParams(window.location.search);
  const challenge = query.get("widgetLogin");
  const [returnUrl,setReturnUrl]=useState("");
  const [notice,setNotice]=useState("");
  async function connect(action) {
    if(action==="disconnect" && !window.confirm("Sign the widget out of Yardit?")) return;
    setBusy(true); setError("");
    try {
      const data=await widgetRequest(action,{challenge,confirmed:true});
      if(action==="authorize") {
        if(!/^[a-f0-9]{64}$/.test(data.salt)) throw new Error("Please try again from the widget.");
        const url="intent://login?challenge="+challenge+"&salt="+data.salt+"#Intent;scheme=yarditvendor;package=app.yardit.vendorpilot;end";
        setReturnUrl(url);
        window.location.href=url;
      } else setNotice("Widget signed out.");
    } catch(e){setError(e.message);} finally {setBusy(false);}
  }
  async function download() {
    setBusy(true);
    setError("");
    try { await downloadPackage(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  if(challenge && /^[a-f0-9]{64}$/.test(challenge)) return <div className="space-y-4 rounded-2xl border bg-white p-5">
    <h2 className="text-xl font-bold">Use your Yardit login</h2>
    <p className="break-all font-semibold">{user.email || user.full_name}</p>
    <p>Allow Yardit Vendor on this phone to show your businesses and manage private test pins for seven days. This replaces your previous widget login.</p>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    {returnUrl ? <a className="block rounded-xl bg-teal-900 p-3 text-center font-bold text-white" href={returnUrl}>Return to widget</a> :
      <button disabled={busy} onClick={()=>connect("authorize")} className="w-full rounded-xl bg-teal-900 p-3 font-bold text-white disabled:opacity-50">{busy?"Opening widget…":"Use this Yardit account"}</button>}
    <p className="text-sm">Only continue if you just opened the widget on this phone.</p>
  </div>;
  return <div className="space-y-5">
    {notice && <p role="status" className="rounded-xl bg-teal-100 p-4 font-bold">{notice}</p>}
    {query.has("pair") && <p>Update the widget below to use your Yardit login. No phone code is needed.</p>}
    <div className="rounded-3xl bg-[#123F3C] p-5 text-white">
      <div className="flex items-center gap-2 text-sm font-medium text-teal-100"><Smartphone size={19} /> Android 8 or newer</div>
      <h2 className="mb-1 mt-4 text-2xl font-bold">Yardit Vendor</h2>
      <p className="text-sm text-teal-50">Pick your hours on the home screen. Choose a business and confirm your location right from the widget.</p>
      <button type="button" disabled={busy} onClick={download}
        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#FFB750] px-3 py-3 font-bold text-[#123F3C] disabled:opacity-60">
        <Download size={19}/>{busy ? "Verifying download…" : "Download widget · v0.6"}
      </button>
    </div>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <h2 className="text-lg font-bold">Add it to your phone</h2>
    <ol className="list-decimal space-y-3 pl-5 text-[15px] leading-6">
      <li>Open this page in Chrome on Android. Download and open <strong>Yardit_Vendor_0.6.apk</strong>.</li>
      <li>Choose <strong>Update</strong> if you have v0.5, or <strong>Install</strong> for a new installation. Keep the regular Yardit app installed. If Android asks, allow installs for this browser, then turn that permission off after installing.</li>
      <li>Open Yardit Vendor, sign in if needed, and tap <strong>Location permission</strong>. Choose precise location while using the app. Tap <strong>Add to home screen</strong> if you haven’t already.</li>
      <li>Choose your business and hours on the widget. Tap <strong>Check in</strong>, then <strong>Confirm pin</strong>. You can also pause, resume and end your stop there.</li>
    </ol>
    <p className="text-sm text-slate-600">This test app sits alongside Yardit. Only one private stop can be active per admin account.</p>
    <button disabled={busy} className="underline" onClick={()=>connect("disconnect")}>Sign out of widget</button>
  </div>;
}
