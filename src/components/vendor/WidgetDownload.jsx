import { useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { downloadPackage, widgetRequest } from "@/lib/widgetClient";

export default function WidgetDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pair = new URLSearchParams(window.location.search).get("pair");
  const [code,setCode]=useState("");
  const [notice,setNotice]=useState("");
  async function connect(action) {
    if(!window.confirm(action==="pair" ? "Allow this phone to list your businesses and manage private test pins for seven days? This replaces your previous connection." : "Disconnect your widget?")) return;
    setBusy(true); setError("");
    try {
      await widgetRequest(action,{digest:pair+code.trim().toLowerCase(),confirmed:true});
      setNotice(action==="pair" ? "Connected. Return to the widget and tap Choose business." : "Phone disconnected.");
    } catch(e){setError(e.message);} finally {setBusy(false);}
  }
  async function download() {
    setBusy(true);
    setError("");
    try { await downloadPackage(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="space-y-5">
    {notice && <p role="status" className="rounded-xl bg-teal-100 p-4 font-bold">{notice}</p>}
    {pair && !notice && <section className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-bold">Connect your phone</h2>
      <label>Enter the six characters shown in Yardit Vendor on this phone. Never use a code sent by someone else.
        <input autoComplete="off" maxLength={6} value={code} onChange={e=>setCode(e.target.value)} className="mt-2 w-full rounded-lg border p-3" />
      </label>
      <button disabled={busy||!/^[0-9a-f]{6}$/i.test(code)} onClick={()=>connect("pair")} className="w-full rounded-xl bg-teal-900 p-3 font-bold text-white disabled:opacity-50">Connect for 7 days</button>
    </section>}
    <div className="rounded-3xl bg-[#123F3C] p-5 text-white">
      <div className="flex items-center gap-2 text-sm font-medium text-teal-100"><Smartphone size={19} /> Android 8 or newer</div>
      <h2 className="mb-1 mt-4 text-2xl font-bold">Yardit Vendor</h2>
      <p className="text-sm text-teal-50">Pick your hours on the home screen. Choose a business and confirm your location right from the widget.</p>
      <button type="button" disabled={busy} onClick={download}
        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#FFB750] px-3 py-3 font-bold text-[#123F3C] disabled:opacity-60">
        <Download size={19}/>{busy ? "Verifying download…" : "Download widget · v0.3"}
      </button>
    </div>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <h2 className="text-lg font-bold">Add it to your phone</h2>
    <ol className="list-decimal space-y-3 pl-5 text-[15px] leading-6">
      <li>Open this page in Chrome on Android. Download and open <strong>Yardit_Vendor_0.3.apk</strong>.</li>
      <li>Remove only the old Yardit Vendor test app first. Keep Yardit installed. Choose <strong>Install</strong>. If Android asks, allow installs for this browser, then turn that permission off after installing.</li>
      <li>Open <strong>Yardit Vendor</strong> and tap <strong>Connect to Yardit</strong>. Note the code, approve in Chrome, then return and tap <strong>Add to home screen</strong>. You can also hold a blank spot on your home screen and choose Widgets.</li>
    </ol>
    <p className="text-sm text-slate-600">This test app sits alongside Yardit. Only one private stop can be active per admin account.</p>
    <button disabled={busy} className="underline" onClick={()=>connect("disconnect")}>Disconnect phone</button>
  </div>;
}
