import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useParams, useLocation } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { useAuth } from './hooks/useAuth';
import AppLayout from './shell/AppLayout';
import MobileShell from './shell/MobileShell';
import { BILLING_VISIBLE } from './config';

// The ONE place the app asks whether it is running natively (spec §2.3).
// Everything else branches on `@media (max-width: 768px)`, so the whole mobile
// design can be checked in a browser at 360px without building an APK.
const IS_NATIVE = Capacitor.isNativePlatform();

// Dev-only escape hatch so the native shell can be reviewed in a browser at
// 360px without building an APK — `?shell=mobile` once, and it sticks.
// import.meta.env.PROD strips the whole branch from the production bundle, so
// there is no way to reach it on a deployed site.
let forceMobile = false;
if (!import.meta.env.PROD) {
  try {
    const q = new URLSearchParams(window.location.search).get('shell');
    if (q) localStorage.setItem('pp_shell', q);
    forceMobile = localStorage.getItem('pp_shell') === 'mobile';
  } catch { /* private mode: fall through to the real platform check */ }
}

const Shell = (IS_NATIVE || forceMobile) ? MobileShell : AppLayout;

// Lazy, every one of them. Admin was a static import in the old App.jsx, which
// meant every student downloaded the whole admin panel — seven tabs and their
// recharts usage — inside the APK.
const Dashboard     = lazy(() => import('./pages/Dashboard'));
const ScheduleExam  = lazy(() => import('./pages/ScheduleExam'));
const MyTests       = lazy(() => import('./pages/MyTests'));
const Results       = lazy(() => import('./pages/Results'));
const Contests      = lazy(() => import('./pages/Contests'));
const Mentors       = lazy(() => import('./pages/Mentors'));
const Study         = lazy(() => import('./pages/Study'));
const Forum         = lazy(() => import('./pages/Forum'));
const ForumPost     = lazy(() => import('./pages/ForumPost'));
const AITutor       = lazy(() => import('./pages/AITutor'));
const Profile       = lazy(() => import('./pages/Profile'));
const Billing       = lazy(() => import('./pages/Billing'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Analysis      = lazy(() => import('./pages/Analysis'));
const Roadmap       = lazy(() => import('./pages/Roadmap'));
const Rankings      = lazy(() => import('./pages/Rankings'));
const Mistakes      = lazy(() => import('./pages/Mistakes'));
const Generating       = lazy(() => import('./pages/Generating'));
const TestInstructions = lazy(() => import('./pages/TestInstructions'));
const AIAnalysis       = lazy(() => import('./pages/AIAnalysis'));
const Welcome          = lazy(() => import('./pages/Welcome'));
const VerifyEmail      = lazy(() => import('./pages/VerifyEmail'));
const Intro            = lazy(() => import('./pages/Intro'));
// The public front door for a signed-out visitor on the web. Its own chunk, so nobody who is signed in (or in the app) downloads it.
const Landing          = lazy(() => import('./pages/Landing'));
const ExamRoom      = lazy(() => import('./pages/ExamRoom'));
// Public legal pages — no login, no shell, no onboarding redirect (they are what a payment gateway and the Play Store check).
const Privacy = lazy(() => import('./legal/Privacy'));
const Terms   = lazy(() => import('./legal/Terms'));
const Refund  = lazy(() => import('./legal/Refund'));
const Contact = lazy(() => import('./legal/Contact'));
const About   = lazy(() => import('./legal/About'));
const Pricing = lazy(() => import('./legal/Pricing'));
const Download = lazy(() => import('./legal/Download'));
// Admin panel (web only, own layout). Every page is its own lazy chunk, so students never download any of it.
const AdminLayout    = lazy(() => import('./pages/admin/AdminLayout'));
const AdminDashboard = lazy(() => import('./pages/admin/Dashboard'));
const AdminUsers     = lazy(() => import('./pages/admin/Users'));
const AdminPayments  = lazy(() => import('./pages/admin/ComingSoonPages').then(m => ({ default: m.PaymentsPage })));
const AdminBank      = lazy(() => import('./pages/admin/QuestionBank'));
const AdminContests  = lazy(() => import('./pages/admin/Contests'));
const AdminForum     = lazy(() => import('./pages/admin/Forum'));
const AdminBroadcast = lazy(() => import('./pages/admin/Broadcast'));
const AdminAnalytics = lazy(() => import('./pages/admin/Analytics'));
const AdminSystem    = lazy(() => import('./pages/admin/System'));
const AdminAudit     = lazy(() => import('./pages/admin/Audit'));
const AdminApiLogs   = lazy(() => import('./pages/admin/ApiLogs'));

const Login          = lazy(() => import('./pages/Auth').then(m => ({ default: m.Login })));
const Register       = lazy(() => import('./pages/Auth').then(m => ({ default: m.Register })));
const ForgotPassword = lazy(() => import('./pages/Auth').then(m => ({ default: m.ForgotPassword })));
const ResetPassword  = lazy(() => import('./pages/Auth').then(m => ({ default: m.ResetPassword })));

function Splash() {
  return (
    <div className="route-splash">
      <div className="route-splash-mark">Rank<span>Desk</span></div>
      <div className="route-splash-spinner" />
    </div>
  );
}

import { hasOnboarded } from './onboarding';

// The pre-login intro is for a fresh INSTALL, so it is native-only: someone
// opening the website to sign in should never be walked through slides first.
const seenIntro = () => {
  if (!(IS_NATIVE || forceMobile)) return true;
  try { return localStorage.getItem('pp_intro_seen') === '1'; } catch { return true; }
};

function ProtectedRoute({ children }) {
  const { user, loading, signedOut } = useAuth();
  const { pathname, search } = useLocation();
  if (loading) return <Splash />;
  // Carry the page they wanted so sign-in returns them to it (Login accepts it only if it passes safeNext). The
  // dashboard is where sign-in goes anyway, so it adds nothing there.
  const next = signedOut || pathname === '/' || pathname === '/dashboard' ? '' : `?next=${encodeURIComponent(pathname + search)}`;
  if (!user) return <Navigate to={seenIntro() ? '/login' + next : '/intro'} replace />;
  // A brand-new account lands on /welcome once. Never from inside a live exam,
  // and never from /welcome itself, which would loop.
  // Not for anyone who has already used the product. `pp_onboarded` does not
  // exist for existing accounts the day this ships, and sending a student who has
  // taken tests a screen about a first-run flow is exactly wrong. And never from
  // inside a flow that is spending their test credit.
  // Admins never get /welcome (it is a student first-run flow, and /admin must be reachable on a fresh account).
  const isAdmin = ['admin', 'superadmin'].includes(user.role);
  const inFlow = isAdmin || ['/welcome', '/exam', '/generating', '/test-instructions', '/verify-email'].includes(pathname);
  if (!hasOnboarded() && !inFlow && !(user.total_tests > 0)) {
    return <Navigate to="/welcome" replace />;
  }
  return children;
}

// "/": the website shows the landing page to a signed-out visitor; everyone else goes to the dashboard as before (the guard there sends a
// signed-out native user to /intro or /login). The Android app (and the dev-only ?shell=mobile view of it) never sees the landing page.
function RootRoute() {
  const { user, loading } = useAuth();
  if (IS_NATIVE || forceMobile) return <Navigate to="/dashboard" replace />;
  if (loading) return <Splash />;
  return user ? <Navigate to="/dashboard" replace /> : <Landing />;
}

function AdminRoute({ children }) {
  const { user } = useAuth();
  if (!user || !['admin', 'superadmin'].includes(user.role)) return <Navigate to="/dashboard" replace />;
  return children;
}

function ResultsPage() {
  const { id } = useParams();
  return <Results attemptId={id} />;
}

function AIAnalysisPage() {
  const { id } = useParams();
  return <AIAnalysis attemptId={id} />;
}

// Inside the shell and behind the auth guard — the shape almost every route wants.
const page = (el) => <ProtectedRoute><Shell>{el}</Shell></ProtectedRoute>;

export default function AppRoutes() {
  return (
    <Suspense fallback={<Splash />}>
      <Routes>
        <Route path="/intro" element={<Intro />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/refund" element={<Refund />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/about" element={<About />} />
        <Route path="/pricing" element={<Pricing />} />
        {!IS_NATIVE && <Route path="/download" element={<Download />} />}   {/* not in the Play bundle: it tells people where to buy */}

        {/* No shell: the exam owns the whole viewport and must show no way out. */}
        <Route path="/exam" element={<ProtectedRoute><ExamRoom /></ProtectedRoute>} />

        <Route path="/dashboard" element={page(<Dashboard />)} />
        <Route path="/schedule" element={page(<ScheduleExam />)} />
        <Route path="/my-tests" element={page(<MyTests />)} />
        <Route path="/results/:id" element={page(<ResultsPage />)} />
        <Route path="/study" element={page(<Study />)} />
        <Route path="/forum" element={page(<Forum />)} />
        <Route path="/forum/:id" element={page(<ForumPost />)} />
        <Route path="/ai-tutor" element={page(<AITutor />)} />
        <Route path="/profile" element={page(<Profile />)} />
        <Route path="/notifications" element={page(<Notifications />)} />
        <Route path="/analysis" element={page(<Analysis />)} />
        <Route path="/roadmap" element={page(<Roadmap />)} />
        <Route path="/roadmap/:exam" element={page(<Roadmap />)} />
        <Route path="/rankings" element={page(<Rankings />)} />
        <Route path="/mistakes" element={page(<Mistakes />)} />
        <Route path="/results/:id/analysis" element={page(<AIAnalysisPage />)} />

        {/* The generation flow owns the whole viewport — a tab bar under a
            screen that is mid-way through spending the student's test credit
            is an invitation to walk away from it. */}
        {/* No shell: onboarding is full-screen, and its own back handling
            must not compete with a tab bar. */}
        <Route path="/welcome" element={<ProtectedRoute><Welcome /></ProtectedRoute>} />
        {/* Signed in but possibly unverified, so it needs the auth guard but no shell. */}
        <Route path="/verify-email" element={<ProtectedRoute><VerifyEmail /></ProtectedRoute>} />
        <Route path="/generating" element={<ProtectedRoute><Generating /></ProtectedRoute>} />
        <Route path="/test-instructions" element={<ProtectedRoute><TestInstructions /></ProtectedRoute>} />

        {/* Contests are registered everywhere now. Removing the route was my
            call and it was the wrong one — the founder had asked for a flag he
            controls, not a deletion. The switch is `contests_enabled` in
            app_settings (docs/contest-design.md §2): while it is off the API
            returns an empty list, every contest id 404s, and the enrollment
            payment path refuses, so nobody can be charged for something that
            cannot yet be played. The entry point is hidden by the flag, not by
            the build. */}
        <Route path="/contests" element={page(<Contests />)} />
        {/* Mentorship: same rule as contests — the route exists everywhere, the
            entry points are hidden by the server flag `mentorship_enabled`
            (docs/mentorship.md). With it off the list is empty and requests 403. */}
        <Route path="/mentors" element={page(<Mentors />)} />
        {/* Billing is on the web and in a directly distributed APK (VITE_ANDROID_BILLING). A Play Store build
            does not register it (Play policy) and hides every link to it via BILLING_VISIBLE (config.js);
            a stray /billing there falls through to the dashboard. */}
        {BILLING_VISIBLE && <Route path="/billing" element={page(<Billing />)} />}
        {/* Admin is excluded from the APK (never registered on native): it is a web console with its own
            layout, and it was once a static import that made every student download it. */}
        {!IS_NATIVE && (
          <Route path="/admin" element={<ProtectedRoute><AdminRoute><AdminLayout /></AdminRoute></ProtectedRoute>}>
            <Route index element={<AdminDashboard />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="payments" element={<AdminPayments />} />
            <Route path="bank" element={<AdminBank />} />
            <Route path="contests" element={<AdminContests />} />
            <Route path="forum" element={<AdminForum />} />
            <Route path="broadcast" element={<AdminBroadcast />} />
            <Route path="analytics" element={<AdminAnalytics />} />
            <Route path="system" element={<AdminSystem />} />
            <Route path="audit" element={<AdminAudit />} />
            <Route path="api-logs" element={<AdminApiLogs />} />
            <Route path="question-bank" element={<Navigate to="/admin/bank" replace />} />
            <Route path="*" element={<Navigate to="/admin" replace />} />
          </Route>
        )}

        <Route path="/" element={<RootRoute />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  );
}
