import CheckoutRoutes from "@/components/payment/CheckoutRoutes";
import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import VisualEditAgent from '@/lib/VisualEditAgent'
import NavigationTracker from '@/lib/NavigationTracker'
import { pagesConfig } from './pages.config'
import { BrowserRouter as Router, Navigate, Route, Routes } from 'react-router-dom';
import { base44 } from "@/api/base44Client";
import { isComingSoonModeEnabled, getTesterBypass, shouldBypassComingSoonForCurrentUrl } from '@/lib/comingSoonMode';
import PageNotFound from './lib/PageNotFound';
import ComingSoon from './pages/ComingSoon';
import VendorFlyerClaim from "./components/vendor/flyer/VendorFlyerClaim";
import WidgetPage from "./components/vendor/WidgetPage";
import VendorDashboard from './pages/VendorDashboard';
import AssistedListingApproval from './pages/AssistedListingApproval';
import AssistedHalloweenApproval from './pages/AssistedHalloweenApproval';
import AssistedChristmasApproval from './pages/AssistedChristmasApproval';
import HalloweenClaimLanding from './pages/HalloweenClaimLanding';
import CreateListingUpgradeReturn from './pages/CreateListingUpgradeReturn';
import PrintableChecklist from './pages/PrintableChecklist';
import LaunchChecklist from './pages/LaunchChecklist';
import VendorPinPreview from './pages/VendorPinPreview';
import VendorPublicPage from './pages/VendorPublicPage';
import FindVendors from './pages/FindVendors';
import VendorSignup from './pages/VendorSignup';
import VendorSetup from './pages/VendorSetup';
import VendorAccountIntro from './pages/VendorAccountIntro';
import SportsAccountSignup from './pages/SportsAccountSignup';
import VendorEventDashboard from './pages/VendorEventDashboard';
import LeagueTeamDashboard from './pages/LeagueTeamDashboard';
import TeamDashboard from './pages/TeamDashboard';
import VendorEventFlags from './pages/VendorEventFlags';
import VendorEventSchedule from './pages/VendorEventSchedule';
import VendorEventDetail from './pages/VendorEventDetail';
import LeagueEventMap from './pages/LeagueEventMap';
import AccountOptions from './pages/AccountOptions';
import Events from './pages/Events';
import RewardRedeem from './pages/RewardRedeem';
import PaymentAudit from './pages/PaymentAudit';
import AuthDebug from './pages/AuthDebug';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';
import CommunityGuidelines from './pages/CommunityGuidelines';
import InstallYardit from './pages/InstallYardit';
import PushSetup from './pages/PushSetup';
import CreateListingEntry from './pages/CreateListingEntry';
import CreateListingAI from '@/pages/CreateListingAI';
import CreateHolidayLights from '@/pages/CreateHolidayLights';
import HolidayLightsDetail from '@/pages/HolidayLightsDetail';
import MapboxTest from './pages/MapboxTest';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import YarditSplashScreen from '@/components/install/YarditSplashScreen';
import YarditEventsShell from '@/components/events/YarditEventsShell';
import VendorSignupGate from '@/components/vendor/VendorSignupGate';
import { getPreferredExperience } from '@/lib/experience';

const { Pages, Layout, mainPage } = pagesConfig;
const mainPageKey = mainPage ?? Object.keys(Pages)[0];
const MainPage = mainPageKey ? Pages[mainPageKey] : <></>;

const LayoutWrapper = ({ children, currentPageName }) => Layout ?
  <Layout currentPageName={currentPageName}>{children}</Layout>
  : <>{children}</>;

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, isGuest, isAuthenticated } = useAuth();

  const { data: publicAppSettings = [], isLoading: isLoadingAppSettings } = useQuery({
    queryKey: ["publicAppSettings"],
    queryFn: async () => {
      const response = await base44.functions.invoke("getPublicAppSettings", {});
      return response?.data?.settings || [];
    },
    initialData: [],
    enabled: !isAuthenticated,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });

  if (isLoadingPublicSettings || isLoadingAuth) return <YarditSplashScreen experience={getPreferredExperience()} />;
  if (authError && !isGuest && authError.type === 'user_not_registered') return <UserNotRegisteredError />;

  const isComingSoonMode = isComingSoonModeEnabled(publicAppSettings) && !isAuthenticated && !getTesterBypass() && !shouldBypassComingSoonForCurrentUrl();
  const AdminPage = Pages.AdminLite;
  if (isLoadingAppSettings) return <YarditSplashScreen experience={getPreferredExperience()} />;

  if (isComingSoonMode && /^\/(VendorQuickCheckIn|VendorWidget)\/?$/i.test(window.location.pathname)) {
    return <WidgetPage install={/^\/VendorWidget\/?$/i.test(window.location.pathname)} />;
  }
  if (isComingSoonMode) {
    return <Routes>
      <Route path="/vendor-code" element={<VendorFlyerClaim />} />
      {AdminPage && <Route path="/AdminLite" element={<LayoutWrapper currentPageName="AdminLite"><AdminPage /></LayoutWrapper>} />}
      <Route path="/install" element={<InstallYardit />} />
      <Route path="/InstallYardit" element={<InstallYardit />} />
      <Route path="/PushSetup" element={<PushSetup />} />
    <Route path="/MapboxTest" element={<LayoutWrapper currentPageName="MapboxTest"><MapboxTest /></LayoutWrapper>} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<TermsOfService />} />
      <Route path="/community-guidelines" element={<CommunityGuidelines />} />
      <Route path="/PrivacyPolicy" element={<PrivacyPolicy />} />
      <Route path="/TermsOfService" element={<TermsOfService />} />
      <Route path="/CommunityGuidelines" element={<CommunityGuidelines />} />
      <Route path="/vendors" element={<LayoutWrapper currentPageName="FindVendors"><FindVendors /></LayoutWrapper>} />
      <Route path="/VendorPublicPage" element={<LayoutWrapper currentPageName="VendorPublicPage"><VendorPublicPage /></LayoutWrapper>} />
      <Route path="/vendor/:vendorSlug" element={<LayoutWrapper currentPageName="VendorPublicPage"><VendorPublicPage /></LayoutWrapper>} />
      <Route path="/ComingSoon" element={<ComingSoon />} />
      <Route path="/auth-callback" element={<YarditSplashScreen />} />
      <Route path="/auth-debug" element={<AuthDebug />} />
      <Route path="/halloween" element={<HalloweenClaimLanding />} />
      <Route path="/spooky" element={<HalloweenClaimLanding />} />
      <Route path="/Halloween" element={<HalloweenClaimLanding />} />
      <Route path="/assisted-halloween" element={<AssistedHalloweenApproval />} />
      <Route path="/assisted-christmas" element={<AssistedChristmasApproval />} />
      <Route path="/assisted-listing" element={<AssistedListingApproval />} />
      <Route path="*" element={<Navigate to="/ComingSoon" replace />} />
    </Routes>;
  }

  return <Routes>
    <Route path="/vendor-code" element={<VendorFlyerClaim />} />
    <Route path="/" element={<LayoutWrapper currentPageName={mainPageKey}><MainPage /></LayoutWrapper>} />
    <Route path="/CreateListing" element={<LayoutWrapper currentPageName="CreateListing"><CreateListingEntry /></LayoutWrapper>} />
    <Route path="/CreateListingAI" element={<LayoutWrapper currentPageName="CreateListingAI"><CreateListingAI /></LayoutWrapper>} />
    <Route path="/CreateHolidayLights" element={<LayoutWrapper currentPageName="CreateHolidayLights"><CreateHolidayLights /></LayoutWrapper>} />
    <Route path="/HolidayLightsDetail" element={<LayoutWrapper currentPageName="HolidayLightsDetail"><HolidayLightsDetail /></LayoutWrapper>} />
    {Object.entries(Pages).filter(([path]) => path !== "CreateListing").map(([path, Page]) => <Route key={path} path={`/${path}`} element={<LayoutWrapper currentPageName={path}><Page /></LayoutWrapper>} />)}
    <Route path="/install" element={<LayoutWrapper currentPageName="InstallYardit"><InstallYardit /></LayoutWrapper>} />
    <Route path="/InstallYardit" element={<LayoutWrapper currentPageName="InstallYardit"><InstallYardit /></LayoutWrapper>} />
    <Route path="/PushSetup" element={<PushSetup />} />
    <Route path="/MapboxTest" element={<LayoutWrapper currentPageName="MapboxTest"><MapboxTest /></LayoutWrapper>} />
    <Route path="/VendorWidget" element={<WidgetPage install />} />
    <Route path="/VendorQuickCheckIn" element={<WidgetPage />} />
    <Route path="/VendorDashboard" element={<YarditEventsShell><VendorDashboard /></YarditEventsShell>} />
    <Route path="/VendorSignup" element={<YarditEventsShell><VendorSignupGate><VendorSignup /></VendorSignupGate></YarditEventsShell>} />
    <Route path="/VendorSetup" element={<YarditEventsShell><VendorSignupGate><VendorSetup /></VendorSignupGate></YarditEventsShell>} />
    <Route path="/VendorAccountIntro" element={<YarditEventsShell><VendorSignupGate><VendorAccountIntro /></VendorSignupGate></YarditEventsShell>} />
    <Route path="/SportsAccountSignup" element={<YarditEventsShell><SportsAccountSignup /></YarditEventsShell>} />
    <Route path="/VendorEventDashboard" element={<YarditEventsShell><VendorEventDashboard /></YarditEventsShell>} />
    <Route path="/LeagueTeamDashboard" element={<YarditEventsShell><LeagueTeamDashboard /></YarditEventsShell>} />
    <Route path="/TeamDashboard" element={<YarditEventsShell><TeamDashboard /></YarditEventsShell>} />
    <Route path="/VendorEventFlags" element={<YarditEventsShell><VendorEventFlags /></YarditEventsShell>} />
    <Route path="/VendorEventSchedule" element={<YarditEventsShell><VendorEventSchedule /></YarditEventsShell>} />
    <Route path="/VendorEventPublicPage" element={<LayoutWrapper currentPageName="VendorEventPublicPage"><VendorEventDetail /></LayoutWrapper>} />
    <Route path="/VendorEventDetail" element={<LayoutWrapper currentPageName="VendorEventDetail"><VendorEventDetail /></LayoutWrapper>} />
    <Route path="/AccountOptions" element={<LayoutWrapper currentPageName="AccountOptions"><AccountOptions /></LayoutWrapper>} />
    <Route path="/VendorPinPreview" element={<LayoutWrapper currentPageName="VendorPinPreview"><VendorPinPreview /></LayoutWrapper>} />
    <Route path="/vendors" element={<LayoutWrapper currentPageName="FindVendors"><FindVendors /></LayoutWrapper>} />
    <Route path="/VendorPublicPage" element={<LayoutWrapper currentPageName="VendorPublicPage"><VendorPublicPage /></LayoutWrapper>} />
    <Route path="/vendor/:vendorSlug" element={<LayoutWrapper currentPageName="VendorPublicPage"><VendorPublicPage /></LayoutWrapper>} />
    <Route path="/CreateListingUpgradeReturn" element={<LayoutWrapper currentPageName="CreateListingUpgradeReturn"><CreateListingUpgradeReturn /></LayoutWrapper>} />
    <Route path="/PrintableChecklist" element={<PrintableChecklist />} />
    <Route path="/LaunchChecklist" element={<LayoutWrapper currentPageName="LaunchChecklist"><LaunchChecklist /></LayoutWrapper>} />
    <Route path="/ComingSoon" element={<ComingSoon />} />
    <Route path="/auth-callback" element={<YarditSplashScreen />} />
    <Route path="/auth-debug" element={<AuthDebug />} />
    <Route path="/assisted-listing" element={<AssistedListingApproval />} />
    <Route path="/halloween" element={<HalloweenClaimLanding />} />
      <Route path="/spooky" element={<HalloweenClaimLanding />} />
      <Route path="/Halloween" element={<HalloweenClaimLanding />} />
      <Route path="/assisted-halloween" element={<AssistedHalloweenApproval />} />
      <Route path="/assisted-christmas" element={<AssistedChristmasApproval />} />
    <Route path="/LeagueEventMap" element={<LeagueEventMap />} />
    <Route path="/events" element={<Events />} />
    <Route path="/PaymentAudit" element={<LayoutWrapper currentPageName="PaymentAudit"><PaymentAudit /></LayoutWrapper>} />
    <Route path="/privacy" element={<LayoutWrapper currentPageName="PrivacyPolicy"><PrivacyPolicy /></LayoutWrapper>} />
    <Route path="/terms" element={<LayoutWrapper currentPageName="TermsOfService"><TermsOfService /></LayoutWrapper>} />
    <Route path="/community-guidelines" element={<LayoutWrapper currentPageName="CommunityGuidelines"><CommunityGuidelines /></LayoutWrapper>} />
    <Route path="/PrivacyPolicy" element={<LayoutWrapper currentPageName="PrivacyPolicy"><PrivacyPolicy /></LayoutWrapper>} />
    <Route path="/TermsOfService" element={<LayoutWrapper currentPageName="TermsOfService"><TermsOfService /></LayoutWrapper>} />
    <Route path="/CommunityGuidelines" element={<LayoutWrapper currentPageName="CommunityGuidelines"><CommunityGuidelines /></LayoutWrapper>} />
    <Route path="/reward/redeem/:token" element={<RewardRedeem />} />
    <Route path="*" element={<PageNotFound />} />
  </Routes>;
};

function App() {
  return <AuthProvider><QueryClientProvider client={queryClientInstance}><Router><NavigationTracker /><CheckoutRoutes><AuthenticatedApp /></CheckoutRoutes></Router><Toaster /><VisualEditAgent /></QueryClientProvider></AuthProvider>
}

export default App