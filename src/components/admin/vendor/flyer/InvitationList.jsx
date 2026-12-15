import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { flyerRequest } from "@/lib/vendorFlyer";

const labels={claimed:"Claimed",pending:"Pending",expired:"Expired",claiming:"Processing",retry:"Vendor can retry"};
function date(value){return new Date(value).toLocaleDateString();}
export default function InvitationList({user,busy,onReplace}) {
  const [offset,setOffset] = useState(0);
  const { data, isLoading, error, refetch, isFetching }=useQuery({
    queryKey:["vendorFlyers",user.id,offset],
    queryFn:()=>flyerRequest("list",{offset}),
    staleTime:0,refetchOnMount:"always",retry:false,gcTime:0,
  });
  return <div className="space-y-3">
    <div className="flex items-center justify-between gap-3 text-sm text-slate-600">
      <span>{["master","super_master"].includes(user.role)?"All vendor invitations":"Invitations you issued"}</span>
      <button disabled={isFetching||busy} onClick={()=>refetch()} className="font-bold text-teal-800 underline">Refresh</button>
    </div>
    {isLoading && <p role="status">Loading invitations…</p>}
    {error && <p role="alert">{error.message}</p>}
    {data?.invitations.length===0 && <p className="rounded-xl bg-slate-50 p-4 text-sm">No invitations yet.</p>}
    {data?.invitations.map(item=><div key={item.id} className="rounded-xl border p-4 text-sm">
      <div className="flex items-start justify-between gap-2">
        <strong className="min-w-0 break-words text-base">{item.name}</strong>
        <span className="rounded-md bg-teal-50 px-2 py-1 text-xs font-bold text-teal-900">{labels[item.status]}</span>
      </div>
      <p className="break-all text-slate-600">{item.email}</p>
      <p className="mt-2 text-xs text-slate-600">{item.claimed?"Claimed "+date(item.claimed):"Issued "+date(item.issued)+" · "+(item.status==="expired"?"Expired ":"Expires ")+date(item.expires)}{item.revision>1?" · Reissued "+(item.revision-1)+"×":""}</p>
      {["pending","expired"].includes(item.status) && <button disabled={busy} className="mt-2 min-h-11 font-bold text-teal-800 underline" onClick={()=>onReplace(item)}>Replace code</button>}
    </div>)}
    <div className="flex justify-between py-1 text-sm font-bold">
      {offset>0 && <button disabled={busy} onClick={()=>setOffset(offset-30)}>Previous</button>}
      {data?.more && <button disabled={busy} onClick={()=>setOffset(offset+30)}>Next</button>}
    </div>
  </div>;
}
