import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { QrCode } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { flyerRequest } from "@/lib/vendorFlyer";
import BusinessForm from "./BusinessForm";
import InvitationList from "./InvitationList";

export default function VendorFlyers({user}){
  const [view,setView]=useState("");
  const [issued,setIssued]=useState(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const cache=useQueryClient();
  function change(next){
    if(busy)return;
    setIssued(null);setError("");setView(next);
  }
  async function run(action,params){
    if (busy) return;
    setError("");setBusy(true);
    try {
      const result=await flyerRequest(action,params);
      setIssued(result);
      setView("code");
      cache.invalidateQueries({queryKey:["vendorFlyers",user.id]});
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  function replace(item){
    if(window.confirm("Replace the code for "+item.name+"? The old code will stop working immediately.")){
      run("replace",{id:item.id,revision:item.revision});
    }
  }
  return <>
    <section className="flex flex-wrap items-center gap-3 rounded-2xl bg-[#123f3c] p-4 text-white">
      <QrCode size={26} className="text-[#ffb750]"/>
      <div className="min-w-[140px] flex-1"><h3 className="font-bold">Field Vendor Signup</h3>
        <p className="text-sm text-teal-50">Create a free profile with a flyer code.</p></div>
      <button onClick={()=>change("form")} className="rounded-xl bg-[#ffb750] px-4 py-3 text-sm font-bold text-[#123f3c]">New invitation</button>
      <button onClick={()=>change("list")} className="rounded-xl border border-teal-100/50 px-4 py-3 text-sm font-bold">Track codes</button>
    </section>
    <Dialog open={!!view} onOpenChange={open=>{if(!open)change("");}}>
      <DialogContent className="max-h-[90dvh] w-[94vw] max-w-lg overflow-y-auto rounded-2xl bg-white text-[#123f3c]"
        onPointerDownOutside={e=>{if(issued||busy)e.preventDefault();}}>
        <DialogTitle>{issued?"Write this code on the flyer":view==="list"?"Track vendor codes":"Field Vendor Signup"}</DialogTitle>
        <DialogDescription className="sr-only">Manage one-time Yardit business invitations.</DialogDescription>
        {view==="form" && <BusinessForm busy={busy} onIssue={business=>run("issue",{business})}/>}
        {view==="list" && <InvitationList user={user} busy={busy} onReplace={replace}/>}
        {issued && <div className="space-y-4 text-center">
          <div className="rounded-2xl bg-[#123f3c] p-5 text-white">
            <div className="break-words text-lg font-bold">{issued.invitation.name}</div>
            <div className="break-all text-sm text-teal-100">{issued.invitation.email}</div>
            <div className="my-4 select-all font-mono text-4xl font-bold tracking-wider text-[#ffb750] sm:text-5xl">{issued.code}</div>
            <p className="text-sm">One use · Expires {new Date(issued.invitation.expires).toLocaleDateString(undefined,{month:"short",day:"numeric",year:"numeric"})}</p>
          </div>
          <p className="text-sm">The vendor can scan the flyer or visit <strong>yardit.app/vendor-code</strong>. This code is shown once. Use Track codes to replace it.</p>
          <button className="w-full rounded-xl bg-[#ffb750] p-3 font-bold" onClick={()=>change("")}>Done</button>
          <button className="w-full py-2 font-bold underline" onClick={()=>change("form")}>Invite another vendor</button>
        </div>}
        {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      </DialogContent>
    </Dialog>
  </>;
}
