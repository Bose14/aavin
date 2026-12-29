import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LoadingSpinner } from './LoadingSpinner';

interface Props {
  children: React.ReactNode;
  role?: string | string[];
  allowPasswordChange?: boolean;
}

export function roleHome(role: string) {
  const r = (role || '').toLowerCase();
  if (r === 'admin') return '/admin/tanker';
  if (r === 'gate') return '/gate';
  if (r === 'qc') return '/qc';
  if (r === 'unloading') return '/unloading';
  if (r === 'production') return '/production/receipt-register';
  return '/bmc/dispatch';
}

export default function ProtectedRoute({ children, role, allowPasswordChange = false }: Props) {
  const { user, profile, loading, refreshProfile, signOut } = useAuth();

  if (loading) {
    return (
      <div className="loading full-page">
        <LoadingSpinner size="lg" label="Loading…" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  // still signed in, only the account could not be read just now: offer another try instead of the login page
  if (!profile) {
    return (
      <div className="loading full-page" style={{ flexDirection: 'column', gap: 12 }}>
        <p>Could not load your account. Check the internet connection and try again.</p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn-primary" style={{ width: 'auto' }} onClick={() => void refreshProfile()}>Try again</button>
          <button type="button" className="btn-secondary" style={{ width: 'auto' }} onClick={() => void signOut()}>Sign out</button>
        </div>
      </div>
    );
  }

  if (profile.must_change_password && !allowPasswordChange) {
    return <Navigate to="/change-password" replace />;
  }

  if (role) {
    const userRole = (profile.role || '').toLowerCase();
    const allowedRoles = Array.isArray(role)
      ? role.map((x) => x.toLowerCase())
      : [role.toLowerCase()];
    if (!allowedRoles.includes(userRole)) {
      return <Navigate to={roleHome(profile.role)} replace />;
    }
  }

  return <>{children}</>;
}
