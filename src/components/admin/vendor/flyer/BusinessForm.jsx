const fields = [
  ["business_name","Business name",100,"text",true],
  ["owner_email","Vendor’s Yardit email",254,"email",true],
  ["business_category","Category",65,"text",true],
  ["phone","Business phone",28,"tel"],
  ["business_city","City",80],
  ["website","Website",300],
];
export default function BusinessForm({busy,onIssue}) {
  return <form onSubmit={event=>{
    event.preventDefault();
    if (!busy) onIssue(Object.fromEntries(new FormData(event.currentTarget)));
  }} className="space-y-4">
    <p className="text-sm text-slate-600">Confirm the email with the vendor. They’ll use it to sign in and claim their free business profile.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.slice(0,3).map(([name,label,max,type,required])=><label key={name} className={"text-sm font-semibold " + (required?"sm:col-span-2":"")}>
        {label}{required ? " *" : " (optional)"}
        <input name={name} required={!!required} disabled={busy} type={type||"text"} maxLength={max}
          autoComplete="off" list={name==="business_category"?"flyer-categories":undefined}
          className="mt-1 block h-11 w-full rounded-xl border border-slate-300 px-3 text-base font-normal"/>
      </label>)}
      <datalist id="flyer-categories">{["Event Vendor","Food Truck","Food Vendor","Craft Vendor","Retail Vendor","Service Vendor"].map(option=><option key={option} value={option}/>)}</datalist>
      <details className="sm:col-span-2">
        <summary className="cursor-pointer py-2 text-sm font-bold text-teal-800">Add phone, city, website or description</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {fields.slice(3).map(([name,label,max,type])=><label key={name} className="text-sm font-semibold">
            {label}
            <input name={name} disabled={busy} type={type||"text"} maxLength={max} autoComplete="off"
              className="mt-1 block h-11 w-full rounded-xl border border-slate-300 px-3 text-base font-normal"/>
          </label>)}
      <label className="text-sm font-semibold sm:col-span-2">Business description
        <textarea name="description" disabled={busy} maxLength={500} rows={2} className="mt-1 block w-full rounded-xl border border-slate-300 p-3 text-base font-normal"/>
      </label>
        </div>
      </details>
    </div>
    <button className="w-full rounded-xl bg-[#ffb750] px-3 py-3 font-bold text-[#123f3c] disabled:opacity-60" disabled={busy}>
      {busy?"Preparing profile…":"Generate Code"}
    </button>
    <p className="text-xs text-slate-600">One use · Valid for 30 days · No email sent</p>
  </form>;
}
