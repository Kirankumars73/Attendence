import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, setStoredAuth, type AuthTokens } from '../api/client';
import { GlassButton, GlassCard, GlassInput } from '../components/glass';

export function LoginPage({ onLogin }: { onLogin: (auth: AuthTokens) => void }) {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<AuthTokens>(
        '/v1/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        },
        false,
      );
      setStoredAuth(res);
      onLogin(res);
      navigate('/cohorts');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <GlassCard className="login-card">
        <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
          <div className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>Presence</span>
          </div>
          <p className="muted" style={{ margin: 0 }}>
            Sign in to manage cohorts, live BLE sessions, and attendance reports.
          </p>
          {error ? (
            <div className="banner" role="alert">
              <span aria-hidden="true">△</span> {error}
            </div>
          ) : null}
          <GlassInput
            label="Email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
            placeholder="trainer@presence.local"
          />
          <GlassInput
            label="Password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
            placeholder="••••••••••••"
          />
          <GlassButton variant="primary" type="submit" disabled={loading}>
            {loading ? 'Signing in…' : 'Sign in'}
          </GlassButton>
        </form>
      </GlassCard>
    </div>
  );
}
