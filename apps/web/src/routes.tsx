import { useEffect, useState } from 'react';
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch, getStoredAuth, setStoredAuth, type AuthTokens } from './api/client';
import { GlassButton } from './components/glass';
import { LoginPage } from './pages/LoginPage';
import { CohortsPage } from './pages/CohortsPage';
import { RosterPage } from './pages/RosterPage';
import { SessionsPage } from './pages/SessionsPage';
import { SessionLivePage } from './pages/SessionLivePage';
import { SessionReportPage } from './pages/SessionReportPage';
import { CohortSummaryPage } from './pages/CohortSummaryPage';
import { PolicyPage } from './pages/PolicyPage';
import { TrainersPage } from './pages/TrainersPage';
import { AuditPage } from './pages/AuditPage';
import { PrivacyPage } from './pages/PrivacyPage';

const queryClient = new QueryClient();

export function App() {
  const [auth, setAuth] = useState<AuthTokens | null>(() => getStoredAuth());
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [reduceTransparency, setReduceTransparency] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-reduce-transparency', String(reduceTransparency));
  }, [reduceTransparency]);

  const logout = async () => {
    try {
      await apiFetch('/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: auth?.refreshToken }),
      });
    } catch {
      // ignore logout error
    }
    setStoredAuth(null);
    setAuth(null);
  };

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {!auth ? (
          <Routes>
            <Route path="/login" element={<LoginPage onLogin={setAuth} />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        ) : (
          <div className="app-shell">
            <aside className="glass sidebar no-print">
              <div className="brand">
                <span className="brand-mark" aria-hidden="true" />
                <span>Presence</span>
              </div>
              <nav className="nav" aria-label="Main navigation">
                <NavLink className="nav-link" to="/cohorts">
                  Cohorts
                </NavLink>
                <NavLink className="nav-link" to="/sessions">
                  Sessions
                </NavLink>
                <NavLink className="nav-link" to="/policy">
                  Default policy
                </NavLink>
                {auth.user.role === 'admin' ? (
                  <>
                    <NavLink className="nav-link" to="/trainers">
                      Trainers
                    </NavLink>
                    <NavLink className="nav-link" to="/audit">
                      Audit log
                    </NavLink>
                  </>
                ) : null}
                <NavLink className="nav-link" to="/privacy">
                  Privacy
                </NavLink>
              </nav>

              <div className="stack" style={{ gap: 8 }}>
                <div className="muted" style={{ fontSize: 12 }}>
                  {auth.user.name} ({auth.user.role})
                </div>
                <GlassButton
                  size="sm"
                  onClick={() => {
                    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
                  }}
                >
                  {theme === 'dark' ? 'Light theme' : 'Dark theme'}
                </GlassButton>
                <GlassButton
                  size="sm"
                  onClick={() => {
                    setReduceTransparency((v) => !v);
                  }}
                >
                  {reduceTransparency ? 'Enable glass blur' : 'Reduce transparency'}
                </GlassButton>
                <GlassButton size="sm" onClick={() => void logout()}>
                  Sign out
                </GlassButton>
              </div>
            </aside>

            <main className="main-content">
              <Routes>
                <Route path="/cohorts" element={<CohortsPage />} />
                <Route path="/cohorts/:cohortId/roster" element={<RosterPage />} />
                <Route path="/cohorts/:cohortId/summary" element={<CohortSummaryPage />} />
                <Route path="/cohorts/:cohortId/policy" element={<PolicyPage />} />
                <Route path="/sessions" element={<SessionsPage />} />
                <Route path="/sessions/:sessionId/live" element={<SessionLivePage />} />
                <Route path="/sessions/:sessionId/report" element={<SessionReportPage />} />
                <Route path="/policy" element={<PolicyPage />} />
                <Route path="/trainers" element={<TrainersPage />} />
                <Route path="/audit" element={<AuditPage />} />
                <Route path="/privacy" element={<PrivacyPage />} />
                <Route path="*" element={<Navigate to="/cohorts" replace />} />
              </Routes>
            </main>
          </div>
        )}
      </BrowserRouter>
    </QueryClientProvider>
  );
}
