export default function ClaimReview({details}) {
  return <div className="space-y-2 break-words">
    <h2 className="text-xl font-bold">{details.business_name}</h2>
    <p>{[details.business_category,details.business_city].filter(Boolean).join(" · ")}</p>
    {details.description && <p className="text-sm text-slate-600">{details.description}</p>}
    {details.phone && <p>{details.phone}</p>}
    {details.website && <p className="break-all text-sm">{details.website}</p>}
    <p className="pt-1 text-sm font-medium text-teal-800">Free plan · No payment required</p>
  </div>;
}
