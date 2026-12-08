import { useState, useEffect, useCallback } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabase';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { roleHome } from '../components/ProtectedRoute';
import Captcha from '../components/Captcha';
import aavinLogo from '../assets/aavin-logo.png';

export default function Login() {
  const navigate = useNavigate();
  const { profile, loading: authLoading, authError, clearAuthError } = useAuth();
  const { lang, setLang } = useTranslation();
  const ta = lang === 'ta';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [captchaValid, setCaptchaValid] = useState(false);

  useEffect(() => {
    if (!authLoading && profile) {
      if (profile.must_change_password) {
        navigate('/change-password', { replace: true });
        return;
      }
      navigate(roleHome(profile.role), { replace: true });
    }
  }, [profile, authLoading, navigate]);

  const handleVerify = useCallback((valid: boolean) => setCaptchaValid(valid), []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!captchaValid) {
      setError(ta ? 'முதலில் கேப்ட்சாவை பூர்த்தி செய்யவும்' : 'Please complete the captcha first');
      return;
    }
    clearAuthError();
    setError('');
    setLoading(true);
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) setError(signInErr.message);
    setLoading(false);
  };

  const displayError = error || authError;

  const pillars = [
    {
      label: ta ? 'தூய தயாரிப்புகள்' : 'Pure Products',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 3h6l1 4v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V7l1-4z" />
          <path d="M9 11h6" />
        </svg>
      ),
    },
    {
      label: ta ? 'விவசாயிகள் ஆதரவு' : 'Support Farmers',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
    },
    {
      label: ta ? 'சிறந்த ஆரோக்கியம்' : 'Better Health',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
          <path d="M7.5 12h2l1.5-2.5 2 5 1.5-2.5h2" />
        </svg>
      ),
    },
    {
      label: ta ? 'பசுமை நாளை' : 'A Greener Tomorrow',
      icon: (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10z" />
          <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
        </svg>
      ),
    },
  ];

  return (
    <div className="login-scenic">
      {/* Scenic Tamil Nadu Sky, Temple Gopuram Silhouette, Green Meadows & Milk Wave */}
      <svg className="login-scenic-bg" viewBox="0 0 1440 800" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <defs>
          <linearGradient id="skyGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0969ba" />
            <stop offset="45%" stopColor="#35a9ee" />
            <stop offset="80%" stopColor="#bae6fd" />
            <stop offset="100%" stopColor="#e0f2fe" />
          </linearGradient>
          <linearGradient id="meadowGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#86efac" />
            <stop offset="50%" stopColor="#4ade80" />
            <stop offset="100%" stopColor="#16a34a" />
          </linearGradient>
          <linearGradient id="milkWaveGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="50%" stopColor="#1d74c2" />
            <stop offset="100%" stopColor="#60a5fa" />
          </linearGradient>
        </defs>
        <rect width="1440" height="800" fill="url(#skyGrad)" />

        {/* Soft Drifting Clouds */}
        <g style={{ animation: 'aavin-cloud-drift 16s ease-in-out infinite' }} opacity="0.55" fill="#ffffff">
          <ellipse cx="430" cy="145" rx="140" ry="34" />
          <ellipse cx="485" cy="130" rx="85" ry="28" />
          <ellipse cx="940" cy="120" rx="165" ry="36" />
          <ellipse cx="1010" cy="105" rx="95" ry="26" />
        </g>

        {/* Distant Misty Temple Gopuram Silhouette */}
        <g fill="#7cc5ef" opacity="0.48" transform="translate(650, 210)">
          <rect x="42" y="10" width="56" height="16" rx="2" />
          <polygon points="34,26 106,26 98,64 42,64" />
          <polygon points="28,64 112,64 104,108 36,108" />
          <polygon points="20,108 120,108 112,162 28,162" />
          <polygon points="10,162 130,162 126,240 14,240" />
          <rect x="54" y="180" width="32" height="60" fill="#bae6fd" opacity="0.55" />
        </g>

        {/* Rolling Lush Green Meadows */}
        <path d="M0 545 Q360 475 760 535 T1440 500 L1440 800 L0 800 Z" fill="url(#meadowGrad)" opacity="0.92" />
        <path d="M0 595 Q420 535 860 605 T1440 565 L1440 800 L0 800 Z" fill="#22c55e" opacity="0.65" />

        {/* Sweeping Blue & White Milk Wave */}
        <path d="M0 665 Q360 600 720 675 T1440 620 L1440 800 L0 800 Z" fill="url(#milkWaveGrad)" />
        <path d="M0 685 Q380 622 760 695 T1440 645 L1440 800 L0 800 Z" fill="#ffffff" opacity="0.96" />
      </svg>

      {/* Floating Green Leaves */}
      <svg className="login-leaf" style={{ top: '24%', left: '2%', width: 42, opacity: 0.7 }} viewBox="0 0 40 40" aria-hidden="true">
        <path d="M6 34 C10 12 24 6 36 6 C34 22 24 32 6 34 Z" fill="#65a30d" />
      </svg>
      <svg className="login-leaf" style={{ top: '16%', right: '3%', width: 34, opacity: 0.65, animationDelay: '1.8s' }} viewBox="0 0 40 40" aria-hidden="true">
        <path d="M6 34 C10 12 24 6 36 6 C34 22 24 32 6 34 Z" fill="#84cc16" />
      </svg>

      {/* Top Header */}
      <header className="login-topbar">
        <div className="login-brand-lockup">
          <img src={aavinLogo} alt="Aavin" />
          <span className="login-tagline">{ta ? 'தூய்மை. புதுமை. ஆரோக்கியம்.' : 'Pure. Fresh. Healthy.'}</span>
        </div>

        <div className="login-fed-wrap">
          <div className="login-fed-badge">
            <span>{ta ? 'தமிழ்நாடு கூட்டுறவு பால் உற்பத்தியாளர்கள் இணையம்' : "Tamil Nadu Co-operative Milk Producers' Federation Ltd."}</span>
          </div>
          <div className="lang-toggle" role="group" aria-label="Language" style={{ background: 'rgba(255,255,255,0.92)' }}>
            <button type="button" className={`lang-btn ${lang === 'en' ? 'active' : ''}`} onClick={() => setLang('en')}>EN</button>
            <button type="button" className={`lang-btn ${lang === 'ta' ? 'active' : ''}`} onClick={() => setLang('ta')}>தமிழ்</button>
          </div>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="login-main-grid">
        {/* Left Hero */}
        <section className="login-hero-col">
          <h2 className="login-hero-title">
            {ta ? (
              <>ஆரோக்கியமான<br />நாளையுடன் இணைவோம்</>
            ) : (
              <>Together for a<br />Healthier Tomorrow</>
            )}
          </h2>
          <svg className="login-hero-swoosh" viewBox="0 0 340 14" fill="none" aria-hidden="true">
            <path d="M4 10 Q160 1 336 8" stroke="#70b423" strokeWidth="5" strokeLinecap="round" />
          </svg>
          <p className="login-hero-sub">
            {ta ? 'ஆவின் — தமிழ்நாடு முழுவதும் ஆரோக்கியமான வாழ்க்கையை வளர்க்கிறது' : 'Aavin — Nourishing Lives Across Tamil Nadu'}
          </p>

          <div className="login-pillars">
            {pillars.map((p, idx) => (
              <div key={p.label} className="login-pillar" style={{ animationDelay: `${0.08 * idx}s` }}>
                <div className="login-pillar-circle">{p.icon}</div>
                <span>{p.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* Right Floating Frosted Glass Login Card */}
        <section className="login-glass-card">
          <div className="login-card-head">
            <h1>{ta ? 'நல்வரவு!' : 'Welcome Back!'}</h1>
            <p>{ta ? 'தொடர உங்கள் கணக்கில் உள்நுழையவும்' : 'Sign in to continue'}</p>
            <div className="login-card-divider" />
          </div>

          <form onSubmit={handleSubmit} className="auth-form">
            <div className="form-group">
              <label>{ta ? 'மின்னஞ்சல்' : 'Email'}</label>
              <div className="login-pill-field">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1b74b5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@aavin.gov.in"
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>{ta ? 'கடவுச்சொல்' : 'Password'}</label>
              <div className="login-pill-field">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1b74b5" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  style={{ background: 'none', border: 'none', color: '#475569', cursor: 'pointer', display: 'inline-flex', padding: 4 }}
                >
                  {showPassword ? '🙈' : '👁'}
                </button>
              </div>
            </div>

            <Captcha onVerify={handleVerify} />
            {displayError && <p className="auth-error">{displayError}</p>}

            <button type="submit" disabled={loading || !captchaValid} className="login-pill-submit">
              <span>{loading ? (ta ? 'உள்நுழைகிறது…' : 'Signing in…') : (ta ? 'உள்நுழை' : 'Login')}</span>
              <span aria-hidden="true">→</span>
            </button>
          </form>
        </section>
      </main>

      {/* Bottom Trust Strip + Copyright */}
      <footer className="login-bottom-bar">
        <div className="login-trust-items">
          <span className="login-trust-item">✓ {ta ? '24/7 சேவை' : '24/7 Support'}</span>
          <span className="login-trust-item">✓ {ta ? 'பாதுகாப்பானது & நம்பகமானது' : 'Secure & Reliable'}</span>
          <span className="login-trust-item">✓ {ta ? 'மக்கள் சேவையில்' : 'Serving the People'}</span>
        </div>
        <div>
          Designed and Developed by <strong>Azhizen Solutions (OPC) Private Limited</strong> . &copy; All Rights Reserved.
        </div>
      </footer>
    </div>
  );
}
