import { useQuery } from "@tanstack/react-query";
import { base44, isVendorPilotPreview } from "@/api/base44Client";

export default function VendorTestBoundary({ children }) {
  const { data, isLoading, refetch, isFetching, isError } = useQuery({
    queryKey: ["vendorTestEnvironment"],
    queryFn: async () => (await base44.functions.invoke("getPublicAppSettings", {})).data?.testData === true,
    enabled: isVendorPilotPreview,
    retry: 1,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });

  if (!isVendorPilotPreview) return children;
  if (isLoading || (isFetching && !data)) {
    return <p className="p-5 text-center" role="status">Checking the test database…</p>;
  }
  if (data !== true || isError) return (
    <div className="mx-auto max-w-lg space-y-3 rounded-2xl bg-amber-50 p-5 text-amber-950" role="alert">
      <strong>Vendor testing paused</strong>
      <p>Yardit couldn’t confirm this preview is using test data. Check the Test Data setting in Base44 before continuing.</p>
      <button type="button" className="underline" onClick={() => refetch()}>Check again</button>
    </div>
  );
  return <>
    <div className="bg-teal-900 px-4 py-2 text-center text-sm font-semibold text-white" role="status">
      Vendor test data • Use a sample business and a public location.
      {window.location.pathname === "/VendorDashboard" &&
        <a href="/VendorSignup?organizer=vendor_event&mode=add" className="ml-2 underline">Set up a test business</a>}
    </div>
    {children}
  </>;
}
