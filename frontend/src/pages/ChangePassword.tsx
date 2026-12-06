import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../supabase';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { roleHome } from '../components/ProtectedRoute';
import { useTranslation } from '../context/LanguageContext';
import aavinLogo from '../assets/aavin-logo.png';

export default function ChangePassword() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const { profile, refreshProfile, signOut } = useAuth();
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (password.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setSaving(true);
    try {
      const { error: authErr } = await supabase.auth.updateUser({
        password,
        data: { must_change_password: false },
      });
      if (authErr) throw authErr;

      await api.post('/users/complete-password-change').catch(() => {});
      await refreshProfile();

      const home = roleHome(profile?.role || '');
      navigate(home, { replace: true });
    } catch (err: unknown) {
      setError((err as Error)?.message || 'Failed to update password');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '1.25rem' }}>
          <img src={aavinLogo} alt="Aavin" style={{ height: '36px', width: 'auto', objectFit: 'contain' }} />
          <span style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--primary-dark)' }}>{ta ? 'பாதுகாப்பு அமைப்பு' : 'Security Setup'}</span>
        </div>
        <h1>{ta ? 'புதிய கடவுச்சொல்லை அமைக்கவும்' : 'Set your new password'}</h1>
        <p className="auth-subtitle">
          {ta ? 'கணக்கு பாதுகாப்பிற்காக, தொடர்வதற்கு முன் உங்கள் தற்காலிக கடவுச்சொல்லை மாற்றவும்.' : 'For account security, please replace your temporary password before continuing.'}
        </p>

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="form-group">
            <label>{ta ? 'புதிய கடவுச்சொல்' : 'New Password'} <span className="hint">{ta ? '(குறைந்தது 8 எழுத்துகள்)' : '(minimum 8 characters)'}</span></label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={ta ? 'வலுவான புதிய கடவுச்சொல்லை உள்ளிடவும்' : 'Enter a strong new password'}
              required
              minLength={8}
            />
          </div>
          <div className="form-group">
            <label>{ta ? 'புதிய கடவுச்சொல்லை உறுதிப்படுத்தவும்' : 'Confirm New Password'}</label>
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder={ta ? 'புதிய கடவுச்சொல்லை மீண்டும் உள்ளிடவும்' : 'Re-enter your new password'}
              required
              minLength={8}
            />
          </div>
          {error && <p className="auth-error">{error}</p>}
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? (ta ? 'கடவுச்சொல் புதுப்பிக்கப்படுகிறது…' : 'Updating password…') : (ta ? 'கடவுச்சொல்லைப் புதுப்பி & தொடர்' : 'Update Password & Continue')}
          </button>
          <button
            type="button"
            className="btn-signout"
            onClick={async () => {
              await signOut();
              navigate('/login');
            }}
          >
            {ta ? 'வெளியேறு' : 'Sign out'}
          </button>
        </form>
      </div>
    </div>
  );
}
