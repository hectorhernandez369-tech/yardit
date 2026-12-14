import { useState } from "react";
import { Download, Smartphone } from "lucide-react";
import { downloadPackage } from "@/lib/widgetClient";

export default function WidgetDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function download() {
    setBusy(true);
    setError("");
    try { await downloadPackage(); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="space-y-5">
    <div className="rounded-3xl bg-[#123F3C] p-5 text-white">
      <div className="flex items-center gap-2 text-sm font-medium text-teal-100"><Smartphone size={19} /> Android 8 or newer</div>
      <h2 className="mb-1 mt-4 text-2xl font-bold">Yardit Vendor</h2>
      <p className="text-sm text-teal-50">Pick your hours on the home screen. Review your location in Yardit before you check in.</p>
      <button type="button" disabled={busy} onClick={download}
        className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#FFB750] px-3 py-3 font-bold text-[#123F3C] disabled:opacity-60">
        <Download size={19}/>{busy ? "Verifying download…" : "Download widget · v0.2"}
      </button>
    </div>
    {error && <p role="alert" className="text-red-800">{error}</p>}
    <h2 className="text-lg font-bold">Add it to your phone</h2>
    <ol className="list-decimal space-y-3 pl-5 text-[15px] leading-6">
      <li>Open this page in Chrome on Android. Download and open <strong>Yardit_Vendor_0.2.apk</strong>.</li>
      <li>Choose <strong>Install</strong> or <strong>Update</strong>. If Android asks, allow installs for this browser, then turn that permission off after installing.</li>
      <li>Open <strong>Yardit Vendor</strong> and tap <strong>Add to home screen</strong>. You can also hold a blank spot on your home screen and choose Widgets.</li>
    </ol>
    <p className="text-sm text-slate-600">This test app sits alongside Yardit. It updates the earlier widget test if installed.</p>
  </div>;
}
