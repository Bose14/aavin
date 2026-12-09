import { useState, useEffect, useCallback } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabase';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../context/LanguageContext';
import { roleHome } from '../components/ProtectedRoute';
import Captcha from '../components/Captcha';
import loginBg from '../assets/login-bg.webp';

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

  return (
    <div className="login-page">
      <div className="login-stage" style={{ backgroundImage: `url(${loginBg})` }}>
        <div className="lang-toggle login-lang" role="group" aria-label="Language">
          <button type="button" className={`lang-btn ${lang === 'en' ? 'active' : ''}`} onClick={() => setLang('en')}>EN</button>
          <button type="button" className={`lang-btn ${lang === 'ta' ? 'active' : ''}`} onClick={() => setLang('ta')}>தமிழ்</button>
        </div>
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
      </div>
      <footer className="login-footer">
        Designed and Developed by <strong>Azhizen Solutions (OPC) Private Limited</strong> . &copy; All Rights Reserved.
      </footer>
    </div>
  );
}
