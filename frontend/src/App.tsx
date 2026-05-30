import { BrowserRouter, Routes, Route } from 'react-router-dom'
import HomeCreator from './pages/HomeCreator'
import Login from './pages/Login'
import NotFound from './pages/NotFound'
import Layout from './components/layout/Layout'
import Brands from './pages/Brands'
import InfluencerTemplate from './pages/InfluencerTemplate'
import InfluencerProfile from './pages/InfluencerProfile'
import ProtectedRoute from './components/ProtectedRoute'
import LandingPage from './pages/LandingPage'
import Register from './pages/Registrer'
import AdmBrands from './pages/AdmBrands'
import AdmDashboard from './pages/AdmDashboard'
import AdmUsers from './pages/AdmUsers'
import AdmEmails from './pages/AdmEmails'
import AdmAiLogs from './pages/AdmAiLogs'
// import AdmSearchEmail from './pages/AdmSearchEmail'
import Inbox from './pages/Inbox'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import PrivacyPolicy from './pages/PrivacyPolicy'
import TermsOfService from './pages/TermsOfService'

function App() {
  return (
    <BrowserRouter>
      <Routes>

        <Route 
          path="/" 
          element={
            <LandingPage />
          }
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

        <Route element={<ProtectedRoute />}>

          <Route 
            path="/HomeCreator" 
            element={
              <Layout>
                <HomeCreator />
              </Layout>
            }
          />
          <Route 
            path="/brands" 
            element={
              <Layout>
                <Brands />
              </Layout>
            }
          />

          <Route 
            path="/template" 
            element={
              <Layout>
                <InfluencerTemplate />
              </Layout>
            }
          />

          <Route
            path="/inbox"
            element={
              <Layout>
                <Inbox />
              </Layout>
            }
          />

          <Route
            path="/adm"
            element={
              <Layout>
                <AdmDashboard />
              </Layout>
            }
          />

          <Route
            path="/adm/brands"
            element={
              <Layout>
                <AdmBrands />
              </Layout>
            }
          />

          <Route
            path="/adm/users"
            element={
              <Layout>
                <AdmUsers />
              </Layout>
            }
          />

          <Route
            path="/adm/emails"
            element={
              <Layout>
                <AdmEmails />
              </Layout>
            }
          />

          <Route
            path="/adm/ai-logs"
            element={
              <Layout>
                <AdmAiLogs />
              </Layout>
            }
          />

          {/* <Route 
            path="/adm/searchemail"
            element={
              <Layout>
                <AdmSearchEmail />
              </Layout>
            }
          /> */}

          <Route 
            path="/profile-influencer" 
            element={
              <Layout>
                <InfluencerProfile />
              </Layout>
            }
          />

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