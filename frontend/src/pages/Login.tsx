import { useState, useEffect, useCallback } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabase';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { roleHome } from '../components/ProtectedRoute';
import Captcha from '../components/Captcha';
import aavinLogo from '../assets/aavin-logo.png';

const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

export default function Login() {
  const navigate = useNavigate();
  const { profile, loading: authLoading, authError, clearAuthError } = useAuth();
  const { lang, setLang } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [captchaValid, setCaptchaValid] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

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
    if (!captchaValid) { setError('Please complete the captcha first'); return; }
    clearAuthError();
    setError('');
    setLoading(true);
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) setError(signInErr.message);
    setLoading(false);
  };

  const displayError = error || authError;
  const ta = lang === 'ta';
  const features = [
    { label: ta ? 'தூய பொருட்கள்' : 'Pure Products', icon: <Icon><path d="M9 3h6M10 3v3l-2 3v11a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V9l-2-3V3" /><path d="M8 12h8" /></Icon> },
    { label: ta ? 'விவசாயிகளுக்கு ஆதரவு' : 'Support Farmers', icon: <Icon><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.4" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 14.5c3 0 6 1.5 6 5" /></Icon> },
    { label: ta ? 'நல்ல ஆரோக்கியம்' : 'Better Health', icon: <Icon><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /><path d="M6 12h3l1.5-3 2 5 1.5-2H18" /></Icon> },
    { label: ta ? 'பசுமையான நாளை' : 'A Greener Tomorrow', icon: <Icon><path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14" /><path d="M5 19c3-5 6-8 10-10" /></Icon> },
  ];

  return (
    <div className="login-page">
      <header className="login-top">
        <img src={aavinLogo} alt="Aavin" className="login-logo" />
        <div className="login-top-right">
          <span className="login-org">Tamil Nadu Co-operative<br />Milk Producers&apos; Federation Limited</span>
          <div className="lang-toggle" role="group" aria-label="Language">
            <button type="button" className={`lang-btn ${lang === 'en' ? 'active' : ''}`} onClick={() => setLang('en')}>EN</button>
            <button type="button" className={`lang-btn ${lang === 'ta' ? 'active' : ''}`} onClick={() => setLang('ta')}>தமிழ்</button>
          </div>
        </div>
      </header>

      <main className="login-main">
        <section className="login-hero">
          <h1>{ta ? 'ஆரோக்கியமான நாளைக்காக' : 'Together for a'}<br /><span>{ta ? 'ஒன்றாக' : 'Healthier Tomorrow'}</span></h1>
          <p>{ta ? 'ஆவின் – தமிழ்நாடு முழுவதும் வாழ்வை வளப்படுத்துகிறது' : 'Aavin – Nourishing Lives Across Tamil Nadu'}</p>
          <ul className="login-features">
            {features.map((f) => <li key={f.label}><span className="login-feature-icon">{f.icon}</span>{f.label}</li>)}
          </ul>
        </section>

        <section className="login-card">
          <h2>{ta ? 'மீண்டும் வருக!' : 'Welcome Back!'}</h2>
          <p className="login-sub">{ta ? 'தொடர உள்நுழையவும்' : 'Sign in to continue'}</p>
          <div className="login-rule" />
          <form onSubmit={handleSubmit} className="login-form">
            <label className="login-field">
              <span className="login-field-icon"><Icon><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></Icon></span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={ta ? 'பயனர் பெயர் (மின்னஞ்சல்)' : 'Username (email)'} aria-label={ta ? 'மின்னஞ்சல்' : 'Username (email)'} autoComplete="username" required />
            </label>
            <label className="login-field">
              <span className="login-field-icon"><Icon><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Icon></span>
              <input type={showPassword ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={ta ? 'கடவுச்சொல்' : 'Password'} aria-label={ta ? 'கடவுச்சொல்' : 'Password'} autoComplete="current-password" required />
              <button type="button" className="login-eye" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'}>
                <Icon><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{!showPassword && <path d="M3 3l18 18" />}</Icon>
              </button>
            </label>
            <Captcha onVerify={handleVerify} />
            {displayError && <p className="auth-error">{displayError}</p>}
            <button type="submit" disabled={loading || !captchaValid} className="login-submit">
              {loading ? (ta ? 'உள்நுழைகிறது…' : 'Signing in…') : (ta ? 'உள்நுழை' : 'Login')}
            </button>
          </form>
        </section>
      </main>

      <svg className="login-hills" viewBox="0 0 1600 200" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 120 C300 40 600 170 900 100 C1150 45 1400 110 1600 70 L1600 200 L0 200Z" fill="#8fd16a" opacity="0.55" />
        <path d="M0 150 C350 90 700 190 1000 135 C1250 95 1450 150 1600 120 L1600 200 L0 200Z" fill="#5fb344" opacity="0.7" />
        <path d="M0 180 C400 140 800 200 1200 165 C1400 150 1500 170 1600 160 L1600 200 L0 200Z" fill="#fff" opacity="0.9" />
      </svg>

      <footer className="login-footer">
        <span>{ta ? '24/7 ஆதரவு' : '24/7 Support'}</span><span>{ta ? 'பாதுகாப்பு மற்றும் நம்பகம்' : 'Secure & Reliable'}</span><span>{ta ? 'மக்களுக்கு சேவை' : 'Serving the People'}</span>
        <small>Designed and Developed by <strong>Azhizen Solutions (OPC) Private Limited</strong> . &copy; All Rights Reserved.</small>
      </footer>
    </div>
  );
}
