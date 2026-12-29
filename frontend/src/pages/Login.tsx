import { useState, useEffect, useCallback, useRef } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabase';
import { useAuth } from '../context/AuthContext';
import { useSuperAdmin } from '../lib/useSuperAdmin';
import { useTranslation } from '../context/LanguageContext';
import { roleHome } from '../components/ProtectedRoute';
import Captcha from '../components/Captcha';
import aavinLogo from '../assets/aavin-logo.png';
import groundImg from '../assets/login/ground.webp';
import templeImg from '../assets/login/temple.webp';
import skylineImg from '../assets/login/skyline.webp';

const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

export default function Login() {
  const navigate = useNavigate();
  const { profile, loading: authLoading, authError, clearAuthError } = useAuth();
  const { me: superAdmin, loading: superLoading } = useSuperAdmin(!authLoading && profile?.role === 'admin');
  const { lang } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [captchaValid, setCaptchaValid] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // On windows wider than 16:9 the scene picture is scaled up just enough to reach the window edges (no gaps, nothing repeated).
  const stageRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fit = () => {
      const el = stageRef.current;
      if (!el) return;
      const w = el.clientWidth;
      const gutter = Math.max(0, (document.documentElement.clientWidth - w) / 2);
      const gk = 1 + gutter / (0.5925 * w);
      el.style.setProperty('--gk', String(Math.min(gk, 1.15)));
      el.style.setProperty('--sk', String(Math.min(1 + gutter / (0.319 * w), 1.3)));
      el.style.setProperty('--gfade', gk > 1.15 ? '8%' : '0%'); // very wide screens: soften the picture edge instead of growing it further
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  useEffect(() => {
    if (!authLoading && profile && !superLoading) {
      if (profile.must_change_password) {
        navigate('/change-password', { replace: true });
        return;
      }
      navigate(superAdmin ? '/admin/super/dashboard' : roleHome(profile.role), { replace: true });
    }
  }, [profile, authLoading, superAdmin, superLoading, navigate]);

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
  const assurances = [
    { label: ta ? '24/7 ஆதரவு' : '24/7 Support', icon: <Icon><path d="M4 14v-2a8 8 0 0 1 16 0v2" /><rect x="3" y="14" width="4" height="6" rx="2" /><rect x="17" y="14" width="4" height="6" rx="2" /><path d="M19 20c0 1.5-2 2-5 2" /></Icon> },
    { label: ta ? 'பாதுகாப்பு மற்றும் நம்பகம்' : 'Secure & Reliable', icon: <Icon><path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></Icon> },
    { label: ta ? 'மக்களுக்கு சேவை' : 'Serving the People', icon: <Icon><path d="M3 12l4-4 4 2 3-2 4 3 3-1" /><path d="M7 8l-4 4 6 6a2 2 0 0 0 3 0l8-8" /></Icon> },
  ];

  return (
    <div className="login-page">
      <div className="login-stage" ref={stageRef}>
        <div className="ls-photo" aria-hidden="true">
          <img className="ls-temple" src={templeImg} alt="" width={243} height={320} />
          <img className="ls-ground" src={groundImg} alt="" width={948} height={260} />
        </div>
        <div className="ls-base" aria-hidden="true" />
        <img className="ls-skyline" src={skylineImg} alt="" aria-hidden="true" width={510} height={90} />
        <div className="ls-hero">
          <img className="ls-logo" src={aavinLogo} alt="Aavin" />
          <p className="ls-tagline">Pure. Fresh. Healthy.</p>
          <h1 className="ls-headline">{ta ? 'ஆரோக்கியமான நாளைக்காக' : 'Together for a'}<br /><span>{ta ? 'ஒன்றாக' : 'Healthier Tomorrow'}</span></h1>
          <p className="ls-sub">{ta ? 'ஆவின் – தமிழ்நாடு முழுவதும் வாழ்வை வளப்படுத்துகிறது' : 'Aavin – Nourishing Lives Across Tamil Nadu'}</p>
          <ul className="ls-features">
            {features.map((f) => <li key={f.label}><span>{f.icon}</span>{f.label}</li>)}
          </ul>
        </div>
        <ul className="ls-assure">
          {assurances.map((x) => <li key={x.label}>{x.icon}{x.label}</li>)}
        </ul>
        <section className="login-card">
          <h2>{ta ? 'மீண்டும் வருக!' : 'Welcome Back!'}</h2>
          <p className="login-sub">{ta ? 'தொடர உள்நுழையவும்' : 'Sign in to continue'}</p>
          <div className="login-rule" />
          <form onSubmit={handleSubmit} className="login-form" data-no-confirm>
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
      </div>
      <footer className="login-footer">
        <span>Designed and Developed by <strong>Azhizen Solutions (OPC) Private Limited</strong> . &copy; All Rights Reserved.</span>
      </footer>
    </div>
  );
}
