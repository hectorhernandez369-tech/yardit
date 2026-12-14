import { base44 } from "@/api/base44Client";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Store } from "lucide-react";

export default function VendorLaunchGate({ signedOut = false }) {
  const navigate = useNavigate();
  return (
    <div className="min-h-[calc(100vh-140px)] bg-[#F3E6CF] flex items-center justify-center p-4">
      <Card className="max-w-lg w-full border-2 border-[#2C4F4E] bg-white shadow-xl">
        <CardContent className="p-8 text-center space-y-4">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-[#5DADA5]/10 flex items-center justify-center">
            <Store className="h-7 w-7 text-[#2C4F4E]" />
          </div>
          <h2 className="text-2xl font-bold text-[#2C4F4E]">Vendor Accounts Are Coming Soon</h2>
          <p className="text-sm text-slate-600">
            Vendor testing is by invitation. Sign in with the email address on your invitation to set up your free profile.
          </p>
          <div className="flex flex-col gap-2 pt-2">
            {signedOut && <Button onClick={() => base44.auth.redirectToLogin(window.location.href)}>Sign in to test</Button>}
            <Button onClick={() => navigate("/")} className="w-full bg-[#5DADA5] hover:bg-[#4A9B93] text-white">
              Back to Yardit
            </Button>
            <Button variant="outline" onClick={() => navigate("/ContactSupport")} className="w-full border-[#2C4F4E] text-[#2C4F4E]">
              Contact Support
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}