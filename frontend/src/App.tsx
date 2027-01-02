import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import HomeCreator from './pages/HomeCreator'
import Login from './pages/Login'
import NotFound from './pages/NotFound'
import Layout from './components/layout/Layout'
import Brands from './pages/Brands'
import InfluencerTemplate from './pages/InfluencerTemplate'
import InfluencerProfile from './pages/InfluencerProfile'
import PublicCreatorProfile from './pages/CreatorPublicProfile'
import ProtectedRoute from './components/ProtectedRoute'
import { authClient } from './lib/authClient'
import LandingPage from './pages/LandingPage'
import PlanComparisonPage from './pages/PlanComparisonPage'
import Register from './pages/Registrer'
import AdmBrands from './pages/AdmBrands'
import AdmDashboard from './pages/AdmDashboard'
import AdmUsers from './pages/AdmUsers'
import AdmTalents from './pages/AdmTalents'
import AdmBusinesses from './pages/AdmBusinesses'
import TalentWorkspaceLayout from './components/talent/TalentWorkspaceLayout'
import TalentManagerWorkspace from './pages/TalentManagerWorkspace'
import TalentCreatorProfilesPage from './pages/TalentCreatorProfilesPage'
import TalentInboxPage from './pages/TalentInboxPage'
import TalentBrandsPage from './pages/TalentBrandsPage'
import TalentCreatorOverview from './pages/TalentCreatorOverview'
import TalentCreatorBrandContactsPage from './pages/TalentCreatorBrandContactsPage'
import TalentOffersPage from './pages/TalentOffersPage'
import TalentTemplatesPage from './pages/TalentTemplatesPage'
import AdmEmails from './pages/AdmEmails'
import AdmMarketing from './pages/AdmMarketing'
import AdmNotifications from './pages/AdmNotifications'
import AITeamLayout from './pages/admin/ai-team/AITeamLayout'
import AIOverview from './pages/admin/ai-team/AIOverview'
import AIOrganization from './pages/admin/ai-team/AIOrganization'
import AIAgents from './pages/admin/ai-team/AIAgents'
import AIAgentDetail from './pages/admin/ai-team/AIAgentDetail'
import AIExecutionLogs from './pages/admin/ai-team/AIExecutionLogs'
import AIExecutionDetail from './pages/admin/ai-team/AIExecutionDetail'
import AIUsageCosts from './pages/admin/ai-team/AIUsageCosts'
import AITools from './pages/admin/ai-team/AITools'
import AIToolDetail from './pages/admin/ai-team/AIToolDetail'
import AIDepartmentDetail from './pages/admin/ai-team/AIDepartmentDetail'
import AIAutomations from './pages/admin/ai-team/AIAutomations'
import AIKnowledge from './pages/admin/ai-team/AIKnowledge'
import AILearningCenter from './pages/admin/ai-team/AILearningCenter'
// import AdmSearchEmail from './pages/AdmSearchEmail'
import Inbox from './pages/Inbox'
import CreatorCollabs from './pages/CreatorCollabs'
import CreatorPlanner from './pages/CreatorPlanner'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import PrivacyPolicy from './pages/PrivacyPolicy'
import TermsOfService from './pages/TermsOfService'
import { captureAffiliateCode } from './lib/affiliateAttribution'
import BusinessLanding from './pages/business/BusinessLanding'
import BusinessAuth from './pages/business/BusinessAuth'
import BusinessLayout from './components/business/BusinessLayout'
import BusinessHome from './pages/business/BusinessHome'
import BusinessInbox from './pages/business/BusinessInbox'
import BusinessCampaigns from './pages/business/BusinessCampaigns'
import EmailFormsPage from './pages/EmailFormsPage'
import PublicEmailForm from './pages/PublicEmailForm'
import BusinessCreators from './pages/business/BusinessCreators'
import BusinessProfile from './pages/business/BusinessProfile'
import BusinessAccount from './pages/business/BusinessAccount'
import BusinessManage from './pages/business/BusinessManage'
import { BusinessBrandWorkspaceLayout } from './components/business/BusinessBrandSections'
import { fetchCurrentUser, getMyTalentWorkspace } from './lib/api'
import BrandLoadingLogo from './components/BrandLoadingLogo'
import InAppInboxToasts from './components/InAppInboxToasts'
import { BUSINESS_FEATURE_ENABLED, BUSINESS_SIGNUP_ENABLED } from './lib/businessFeature'

function BusinessFeatureRoute() {
  if (!BUSINESS_FEATURE_ENABLED) return <Navigate to="/for-business" replace />
  return <Outlet />
}

function BusinessSignupRoute() {
  const hasWorkspaceInvitation = new URLSearchParams(window.location.search).has("invite")
  if (!BUSINESS_SIGNUP_ENABLED && !hasWorkspaceInvitation) return <Navigate to="/for-business?signup=coming-soon" replace />
  return <BusinessAuth mode="register" />
}

function AppStartPage() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)

  // A Home Screen install starts at `/` on older installs. Send it through
  // the protected app route so Better Auth can restore the saved cookie.
  return standalone ? <Navigate to="/HomeCreator" replace /> : <LandingPage />
}

function AffiliateReferralCapture() {
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const referralCode = params.get('ref')
    if (!referralCode) return

    // Keep an untrusted code only long enough to complete signup; the server
    // validates it and issues the signed HttpOnly attribution cookie.
    void captureAffiliateCode(referralCode).catch(() => {})
    params.delete('ref')
    const query = params.toString()
    navigate({
      pathname: location.pathname,
      search: query ? `?${query}` : '',
      hash: location.hash,
    }, { replace: true })
  }, [location.hash, location.pathname, location.search, navigate])

  return null
}

function CreatorAdminAccountRoute() {
  const [role, setRole] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoadFailed(false)
    fetchCurrentUser({ globalLoading: false, timeoutMs: 12_000 })
      .then((user: any) => {
        if (!active) return
        // A failed /user/me response is not evidence that this is a Creator.
        if (!user?.role) {
          setRole(null)
          setLoadFailed(true)
          return
        }
        setRole(String(user.role))
      })
      .catch(() => { if (active) setLoadFailed(true) })
    return () => { active = false }
  }, [attempt])

  if (role === null && !loadFailed) return <main role="status" aria-label="Loading account" className="fixed inset-0 z-[20000] flex items-center justify-center bg-white"><BrandLoadingLogo className="h-16 w-16" /></main>
  if (loadFailed) return <main className="fixed inset-0 z-[20000] flex items-center justify-center bg-white px-5"><div className="max-w-sm text-center"><h1 className="text-sm font-bold text-[#2f2b54]">Could not verify this account</h1><p className="mt-2 text-xs leading-5 text-[#77718f]">Reconnect to WeCollably™ and try again before opening this workspace.</p><button type="button" onClick={() => { setRole(null); setAttempt((current) => current + 1) }} className="mt-4 h-9 rounded-full gradient-brand px-5 text-xs font-bold text-white">Try again</button></div></main>
  if (role === 'Business') return <Navigate to="/business/home" replace />
  return <>
    <Outlet />
    <InAppInboxToasts mode="creator" />
  </>
}

/** Talent Creators use the Talent overview as their only workspace. */
function CreatorWorkspaceAccessRoute() {
  const [access, setAccess] = useState<"loading" | "allowed" | "talent_creator" | "error">("loading")
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setAccess("loading")
    getMyTalentWorkspace()
      .then((workspace) => {
        if (!active) return
        const activeTalentAssignment = workspace.platformRole !== "Adm"
          && workspace.creatorViews.some((view) => view.status === "active")
        setAccess(activeTalentAssignment ? "talent_creator" : "allowed")
      })
      .catch(() => { if (active) setAccess("error") })
    return () => { active = false }
  }, [attempt])

  if (access === "loading") return <main role="status" aria-label="Checking workspace access" className="fixed inset-0 z-[20000] flex items-center justify-center bg-white"><BrandLoadingLogo className="h-16 w-16" /></main>
  if (access === "error") return <main className="fixed inset-0 z-[20000] flex items-center justify-center bg-white px-5"><div className="max-w-sm text-center"><h1 className="text-sm font-bold text-[#2f2b54]">Could not verify workspace access</h1><p className="mt-2 text-xs leading-5 text-[#77718f]">Reconnect to WeCollably™ and try again before opening the Creator workspace.</p><button type="button" onClick={() => setAttempt((current) => current + 1)} className="mt-4 h-9 rounded-full gradient-brand px-5 text-xs font-bold text-white">Try again</button></div></main>
  if (access === "talent_creator") return <Navigate to="/talent/overview" replace />
  return <Outlet />
}

/** Admin routes are deliberately isolated from the Business workspace router. */
function PlatformAdminAccountRoute() {
  const [role, setRole] = useState<string | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const navigate = useNavigate()

  useEffect(() => {
    let active = true
    setLoadFailed(false)
    fetchCurrentUser({ globalLoading: false, timeoutMs: 12_000 })
      .then((user: any) => {
        if (!active) return
        if (!user?.role) {
          setRole(null)
          setLoadFailed(true)
          return
        }
        setRole(String(user.role))
      })
      .catch(() => { if (active) setLoadFailed(true) })
    return () => { active = false }
  }, [attempt])

  if (role === null && !loadFailed) return <main role="status" aria-label="Loading account" className="fixed inset-0 z-[20000] flex items-center justify-center bg-white"><BrandLoadingLogo className="h-16 w-16" /></main>
  if (loadFailed) return <main className="fixed inset-0 z-[20000] flex items-center justify-center bg-white px-5"><div className="max-w-sm text-center"><h1 className="text-sm font-bold text-[#2f2b54]">Could not verify this account</h1><p className="mt-2 text-xs leading-5 text-[#77718f]">Reconnect to WeCollably™ and try again before opening Admin.</p><button type="button" onClick={() => { setRole(null); setAttempt((current) => current + 1) }} className="mt-4 h-9 rounded-full gradient-brand px-5 text-xs font-bold text-white">Try again</button></div></main>
  if (role !== "Adm") return <main className="fixed inset-0 z-[20000] flex items-center justify-center bg-white px-5"><div className="max-w-md rounded-3xl border border-[#e8e4f0] bg-white p-7 text-center shadow-sm"><h1 className="text-base font-bold text-[#2f2b54]">Platform Admin account required</h1><p className="mt-2 text-sm leading-6 text-[#77718f]">AI Studio is a WeCollably platform function. It does not use or require a Business workspace. This session is signed in as a {role === "Business" ? "Business" : "Creator"} account.</p><button type="button" onClick={async () => { await authClient.signOut().catch(() => undefined); navigate("/login", { replace: true }) }} className="mt-5 h-10 rounded-full gradient-brand px-5 text-xs font-bold text-white">Switch to an Admin account</button></div></main>
  return <Outlet />
}

function App() {
  return (
    <BrowserRouter>
      <AffiliateReferralCapture />
      <Routes>

        <Route 
          path="/" 
          element={<AppStartPage />}
        />

        <Route 
          path="/login" 
          element={
            <Login />
          } 
        />

        <Route 
          path="/register" 
          element={
            <Register />
          } 
        />

        <Route path="/plans" element={<PlanComparisonPage />} />

        <Route 
          path="/forgot-password" 
          element={
            <ForgotPassword />
          } 
        />

        <Route 
          path="/reset-password" 
          element={
            <ResetPassword />
          } 
        />

        <Route 
          path="/privacy" 
          element={
            <PrivacyPolicy />
          } 
        />

        <Route 
          path="/terms"
          element={
            <TermsOfService />
          } 
        />

        <Route path="/for-business" element={<BusinessLanding />} />
        <Route path="/form/:token" element={<PublicEmailForm />} />
        <Route element={<BusinessFeatureRoute />}>
          <Route path="/business/login" element={<BusinessAuth mode="login" />} />
          <Route element={<ProtectedRoute />}>
            <Route path="/business" element={<BusinessLayout />}>
              <Route index element={<Navigate to="/business/home" replace />} />
              <Route path="home" element={<BusinessHome />} />
              <Route path="inbox" element={<BusinessInbox />} />
              <Route path="creators" element={<BusinessCreators />} />
              <Route path="campaigns" element={<BusinessCampaigns />} />
              <Route path="forms" element={<EmailFormsPage scope="business" />} />
              <Route element={<BusinessBrandWorkspaceLayout />}>
                <Route path="manage" element={<BusinessManage />} />
                <Route path="profile" element={<BusinessProfile />} />
              </Route>
              <Route path="account" element={<BusinessAccount />} />
            </Route>
          </Route>
        </Route>
        <Route path="/business/register" element={<BusinessSignupRoute />} />

        <Route
          path="/creator/:slug"
          element={<PublicCreatorProfile />}
        />

        <Route element={<ProtectedRoute />}>
          <Route element={<CreatorAdminAccountRoute />}>
            <Route element={<CreatorWorkspaceAccessRoute />}>
              <Route path="/HomeCreator" element={<Layout><HomeCreator /></Layout>} />
              <Route path="/brands" element={<Layout><Brands /></Layout>} />
              <Route path="/template" element={<Layout><InfluencerTemplate /></Layout>} />
              <Route path="/collabs" element={<Layout><CreatorCollabs /></Layout>} />
              <Route path="/planner" element={<Layout><CreatorPlanner /></Layout>} />
              <Route path="/inbox" element={<Layout><Inbox /></Layout>} />
              <Route path="/profile-influencer" element={<Layout><InfluencerProfile /></Layout>} />
            </Route>
            <Route path="/talent" element={<TalentWorkspaceLayout />}>
              <Route index element={<TalentManagerWorkspace />} />
              <Route path="profiles" element={<TalentCreatorProfilesPage />} />
              <Route path="inbox" element={<TalentInboxPage />} />
              <Route path="brands" element={<TalentBrandsPage />} />
              <Route path="overview" element={<TalentCreatorOverview />} />
              <Route path="brand-contacts" element={<TalentCreatorBrandContactsPage />} />
              <Route path="offers" element={<TalentOffersPage />} />
              <Route path="templates" element={<TalentTemplatesPage />} />
              <Route path="profile" element={<InfluencerProfile talentUser />} />
            </Route>
          </Route>

          <Route element={<PlatformAdminAccountRoute />}>
            <Route path="/adm" element={<Layout><AdmDashboard /></Layout>} />
            <Route path="/adm/brands" element={<Layout><AdmBrands /></Layout>} />
            <Route path="/adm/users" element={<Layout><AdmUsers /></Layout>} />
            <Route path="/adm/talents" element={<Layout><AdmTalents /></Layout>} />
            <Route path="/adm/businesses" element={<Layout><AdmBusinesses /></Layout>} />
            <Route path="/adm/emails" element={<Layout><AdmEmails /></Layout>} />
            <Route path="/adm/inbox" element={<Layout><AdmMarketing inboxOnly /></Layout>} />
            <Route path="/adm/marketing" element={<Layout><AdmMarketing /></Layout>} />
            <Route path="/adm/notifications" element={<Layout><AdmNotifications /></Layout>} />
            <Route path="/adm/ai-team" element={<Layout><AITeamLayout /></Layout>}>
              <Route index element={<AIOverview />} />
              <Route path="organization" element={<AIOrganization />} />
              <Route path="organization/:departmentId" element={<AIDepartmentDetail />} />
              <Route path="agents" element={<AIAgents />} />
              <Route path="agents/:agentId" element={<AIAgentDetail />} />
              <Route path="tools" element={<AITools />} />
              <Route path="tools/:toolName" element={<AIToolDetail />} />
              <Route path="automations" element={<AIAutomations />} />
              <Route path="knowledge" element={<AIKnowledge />} />
              <Route path="learning" element={<AILearningCenter />} />
              <Route path="learning/:section" element={<AILearningCenter />} />
              <Route path="learning/agents/:agentId/:agentSection?" element={<AILearningCenter />} />
              <Route path="executions" element={<AIExecutionLogs />} />
              <Route path="executions/:executionId" element={<AIExecutionDetail />} />
              <Route path="usage" element={<AIUsageCosts />} />
            </Route>
          </Route>
        </Route>

        <Route 
          path="*" 
          element={
            <NotFound />
          }
        />

      </Routes>
    </BrowserRouter>
  )
}

export default App
