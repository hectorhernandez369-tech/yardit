import { useEffect, useRef, useState } from "react";
import { MapPin, ArrowRight, Store, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { flyerRequest, rememberCode, recoverCode } from "@/lib/vendorFlyer";
import { EVENTS_EXPERIENCE, setPreferredExperience } from "@/lib/experience";
import ClaimReview from "./ClaimReview";

export default function VendorFlyerClaim() {
  const { user, isAuthenticated, navigateToLogin, logout } = useAuth();
  const [code, setCode] = useState(recoverCode);
  const [review, setReview] = useState(null);
  const [account, setAccount] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const returned = useRef(false);
  const logged = !!(isAuthenticated && user?.id);
  const url = window.location.origin + "/vendor-code";

  async function proceed(event) {
    event?.preventDefault();
    if (busy || code.length !== 6) return;
    setError("");
    if (!logged) {
      rememberCode(code);
      navigateToLogin(url);
      return;
    }
    setBusy(true);
    rememberCode("");
    try {
      if (!review) setReview(await flyerRequest("preview",{code}));
      else {
        const data = await flyerRequest("claim",{code,id:review.id,revision:review.revision,confirmed:true});
        setAccount(data.accountId);
        setCode("");
        setReview(null);
      }
    } catch (e) {
      setReview(null);
      setError(e.message);
    } finally { setBusy(false); }
  }
  useEffect(() => {
    if (logged && !returned.current) {
      returned.current = true;
      if (recoverCode()) proceed();
    }
  }, [logged]); // Resume once after Yardit sign-in. Claim always requires a separate tap.

  function openBusiness() {
    try {
      setPreferredExperience(EVENTS_EXPERIENCE);
      sessionStorage.setItem("yardit_explicit_organizer_account_id",account);
    } catch { /* The account is already linked even if storage is off. */ }
    window.location.assign("/VendorDashboard?tab=profile&account=" + encodeURIComponent(account));
  }
  return <main className="min-h-screen bg-[#F5F6EF] px-4 py-8 text-[#123f3c] sm:py-16">
    <div className="mx-auto max-w-md">
      <div className="mb-5 flex items-center gap-2 text-2xl font-black tracking-tight">
        <span className="rounded-xl bg-[#ffb750] p-2"><MapPin size={23} strokeWidth={2.8}/></span>
        Yardit <span className="ml-auto text-xs font-bold uppercase tracking-widest text-[#3e7169]">Vendor signup</span>
      </div>
      <section className="overflow-hidden rounded-3xl border border-[#d7e2db] bg-white shadow-sm">
        <div className="bg-[#123F3C] p-6 text-white">
          {account ? <CheckCircle2 className="mb-4 text-[#FFB750]" /> : <Store className="mb-4 text-[#FFB750]" />}
          <h1 className="text-3xl font-bold tracking-tight">{account ? "You're all set." : review ? "Is this your business?" : "Claim your business"}</h1>
          <p className="mt-2 text-[15px] leading-6 text-teal-50">{account ? "Your free business profile is linked to your Yardit login." : review ? "Check the details before you claim your free profile." : "Use the six digits written on your Yardit flyer."}</p>
        </div>
        {account ? <div className="p-6">
          <button onClick={openBusiness} className="w-full rounded-xl bg-[#FFB750] p-4 font-bold">Open my business</button>
          <p className="mt-4 text-sm text-slate-600">Next time, just sign in to Yardit. You won’t need this code again.</p>
        </div> : <form onSubmit={proceed} className="space-y-5 p-6">
          {review ? <ClaimReview details={review.business}/> : <div>
            <label className="block text-lg font-bold" htmlFor="flyer-code">Enter code here</label>
            <input id="flyer-code" className="mt-2 w-full rounded-2xl border-2 border-[#84aba4] bg-[#f6fbfa] px-2 py-4 text-center font-mono text-3xl font-bold tracking-[0.12em] placeholder:text-slate-400 focus:border-[#123f3c] focus:outline-none focus:ring-2 focus:ring-teal-100"
              type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="000-000" maxLength={12} required disabled={busy}
              value={code.replace(/^(\d{3})(\d+)/,"$1-$2")} onChange={e=>{setCode(e.target.value.replace(/\D/g,"").slice(0,6));setError("");rememberCode("");}}/>
          </div>}
          {logged ? <div className="text-sm text-slate-600">Signed in as <strong className="break-all">{user.email}</strong>
            <button className="mt-1 block font-semibold text-teal-800 underline" type="button" disabled={busy} onClick={()=>{rememberCode(code);logout(url);}}>Use another account</button>
          </div> : <p className="text-sm leading-5 text-slate-600">Next, sign in or create a free Yardit login with the email you gave our team.</p>}
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-900">{error}</p>}
          <button disabled={busy || code.length !== 6} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-[#FFB750] px-3 py-4 font-bold disabled:opacity-60">
            {busy ? "Checking…" : review ? "Claim my business" : logged ? "Review my business" : "Continue"} <ArrowRight size={18}/>
          </button>
          {review && <button type="button" disabled={busy} onClick={()=>{setReview(null);setCode("");}} className="w-full text-sm font-semibold text-teal-800 underline">Use a different code</button>}
        </form>}
      </section>
      {!account && <p className="mt-5 text-center text-sm text-slate-600">Codes last 30 days. Need another? Ask the Yardit team that gave you the flyer.</p>}
    </div>
  </main>;
}
