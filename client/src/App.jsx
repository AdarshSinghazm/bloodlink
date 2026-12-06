import { useEffect } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { homeFor, useAuth } from './auth.jsx';
import { useI18n } from './i18n.jsx';
import { Logo } from './components/ui.jsx';
import heroImg from './assets/img1.jpg';
import stepsImg from './assets/img2.jpg';
import Shell from './components/Shell.jsx';
import { PlatformStats } from './components/Dash.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Donor from './pages/Donor.jsx';
import { DonorAlerts, DonorDonations, DonorProfile } from './pages/DonorPages.jsx';
import Hospital, { FindDonors, HospitalRequests, NewRequest } from './pages/Hospital.jsx';
import RequestDetail from './pages/RequestDetail.jsx';
import Admin from './pages/Admin.jsx';
import Drives from './pages/Drives.jsx';
import Settings from './pages/Settings.jsx';
import { ForgotPassword, ResetPassword, Verify } from './pages/AccountLinks.jsx';

function Home() {
  const { user } = useAuth();
  const { t } = useI18n();
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  const steps = [1, 2, 3, 4];
  return (
    <>
      <section className="hero">
        <div>
          <h1>{t('home_title')}</h1>
          <p className="lede">{t('home_body')}</p>
          <div className="row wrap">
            <Link className="btn lg" to="/register?role=donor">{t('join_donor')}</Link>
            <Link className="btn lg ghost" to="/register?role=hospital">{t('join_hospital')}</Link>
          </div>
          <p className="muted small" style={{ marginTop: 16 }}>
            {t('have_account')} <Link to="/login">{t('signin')}</Link>
          </p>
        </div>
        <img className="art" src={heroImg} width="737" height="491" alt="A nurse looks after a smiling blood donor lying on a donation chair" />
      </section>

      <div style={{ marginTop: 36 }}><PlatformStats /></div>

      <section className="how" id="how-it-works" aria-labelledby="how-title">
        <div className="how-text">
          <h2 id="how-title">{t('hiw_title')}</h2>
          <p className="muted">{t('hiw_sub')}</p>
          <ol className="how-steps">
            {steps.map((n) => (
              <li key={n}>
                <span className="how-num" aria-hidden="true">{n}</span>
                <div>
                  <h3>{t(`h${n}_t`)}</h3>
                  <p>{t(`h${n}_d`)}</p>
                </div>
              </li>
            ))}
          </ol>
          <Link className="btn lg" to="/register">{t('hiw_cta')}</Link>
        </div>
        <img className="art" src={stepsImg} width="1200" height="768" loading="lazy" alt="A nurse with a clipboard beside a donor giving blood" />
      </section>

      <div className="assure">
        <p><strong>{t('assure1_t')}</strong>{t('assure1_d')}</p>
        <p><strong>{t('assure2_t')}</strong>{t('assure2_d')}</p>
      </div>
    </>
  );
}

/** Header + centred container for signed-out pages. */
function PublicLayout() {
  const { user } = useAuth();
  const { lang, setLang, t } = useI18n();
  const { pathname } = useLocation();
  const page = pathname === '/' ? 'page-landing' : pathname === '/login' ? 'page-auth' : '';
  return (
    <div className={page}>
      {pathname === '/login' ? (
        <Link to="/" className="back-btn" aria-label="Back to home">← Back</Link>
      ) : (
      <header className="nav">
        <Link to="/" className="brand"><Logo />BloodLink</Link>
        <div className="row">
          <button className="btn ghost sm" onClick={() => setLang(lang === 'en' ? 'hi' : 'en')} aria-label="Change language">
            {lang === 'en' ? 'हिन्दी' : 'English'}
          </button>
          {user ? <Link className="btn sm" to={homeFor(user.role)}>Open dashboard</Link> : <Link className="btn sm" to="/login">{t('signin')}</Link>}
        </div>
      </header>
      )}
      <main className={pathname === '/login' ? '' : 'container'}><Outlet /></main>
    </div>
  );
}

/** Signed-in area: sidebar shell. */
function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <p className="muted" style={{ padding: 24 }}>Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  return <Shell />;
}

function Guard({ role, children }) {
  const { user } = useAuth();
  if (user.role !== role) return <Navigate to={homeFor(user.role)} replace />;
  return children;
}

const TITLES = {
  '/login': 'Sign in', '/register': 'Create account', '/forgot': 'Forgot password', '/reset': 'Reset password', '/verify': 'Confirm email',
  '/donor': 'Dashboard', '/donor/alerts': 'Notifications', '/donor/donations': 'My donations', '/donor/profile': 'Profile',
  '/hospital': 'Dashboard', '/hospital/new': 'Request blood', '/hospital/find': 'Find donors', '/hospital/requests': 'Requests',
  '/admin': 'Admin', '/drives': 'Blood drives', '/settings': 'Settings',
};

function NotFound() {
  const { t } = useI18n();
  return (
    <main className="container" style={{ textAlign: 'center', paddingTop: 80 }}>
      <h1 style={{ fontSize: '4rem' }}>404</h1>
      <h2>{t('not_found_t')}</h2>
      <p className="muted">{t('not_found_d')}</p>
      <Link className="btn lg" to="/">{t('go_home')}</Link>
    </main>
  );
}

export default function App() {
  const { pathname } = useLocation();
  useEffect(() => {
    const name = TITLES[pathname] || (pathname.startsWith('/hospital/requests/') ? 'Request' : '');
    document.title = name ? `${name} · BloodLink` : 'BloodLink';
  }, [pathname]);
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/verify" element={<Verify />} />
        <Route path="/forgot" element={<ForgotPassword />} />
        <Route path="/reset" element={<ResetPassword />} />
      </Route>

      <Route element={<Protected />}>
        <Route path="/donor" element={<Guard role="donor"><Donor /></Guard>} />
        <Route path="/donor/alerts" element={<Guard role="donor"><DonorAlerts /></Guard>} />
        <Route path="/donor/donations" element={<Guard role="donor"><DonorDonations /></Guard>} />
        <Route path="/donor/profile" element={<Guard role="donor"><DonorProfile /></Guard>} />

        <Route path="/hospital" element={<Guard role="hospital"><Hospital /></Guard>} />
        <Route path="/hospital/new" element={<Guard role="hospital"><NewRequest /></Guard>} />
        <Route path="/hospital/find" element={<Guard role="hospital"><FindDonors /></Guard>} />
        <Route path="/hospital/requests" element={<Guard role="hospital"><HospitalRequests /></Guard>} />
        <Route path="/hospital/requests/:id" element={<Guard role="hospital"><RequestDetail /></Guard>} />

        <Route path="/admin" element={<Guard role="admin"><Admin /></Guard>} />
        <Route path="/drives" element={<Drives />} />
        <Route path="/settings" element={<Settings />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
