import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { GlassButton, GlassCard, GlassInput, GlassModal, Skeleton } from '../components/glass';

interface SessionRow {
  id: string;
  title: string;
  state: string;
  scheduledStart: string;
  scheduledEnd: string;
  shortId: string | null;
  cohort: { id: string; name: string; timezone: string };
}

interface CohortOpt {
  id: string;
  name: string;
}

export function SessionsPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [cohortId, setCohortId] = useState('');
  const [title, setTitle] = useState('');
  const [start, setStart] = useState(() =>
    new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 16),
  );
  const [end, setEnd] = useState(() =>
    new Date(Date.now() + 65 * 60_000).toISOString().slice(0, 16),
  );
  const [err, setErr] = useState<string | null>(null);

  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => apiFetch<{ items: SessionRow[] }>('/v1/sessions?limit=100'),
  });
  const cohorts = useQuery({
    queryKey: ['cohorts'],
    queryFn: () => apiFetch<{ items: CohortOpt[] }>('/v1/cohorts?limit=100'),
  });

  const createSession = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      const targetCohort = cohortId || cohorts.data?.items[0]?.id || '';
      await apiFetch('/v1/sessions', {
        method: 'POST',
        body: JSON.stringify({
          cohortId: targetCohort,
          title,
          scheduledStart: new Date(start).toISOString(),
          scheduledEnd: new Date(end).toISOString(),
        }),
      });
      setOpen(false);
      setTitle('');
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Failed to create session');
    }
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sessions</h1>
          <p className="page-subtitle">
            Schedule sessions, monitor live beacons, and open reports.
          </p>
        </div>
        <GlassButton
          variant="primary"
          onClick={() => {
            setOpen(true);
          }}
        >
          New session
        </GlassButton>
      </div>

      <GlassCard>
        {sessions.isLoading ? (
          <Skeleton height={80} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Cohort</th>
                  <th>Scheduled</th>
                  <th>State</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(sessions.data?.items ?? []).map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 500 }}>{s.title}</td>
                    <td className="muted">{s.cohort.name}</td>
                    <td className="tabular muted">{new Date(s.scheduledStart).toLocaleString()}</td>
                    <td>
                      <span className="flag-tag">{s.state}</span>
                    </td>
                    <td>
                      <div className="row">
                        <Link className="btn btn-sm" to={`/sessions/${s.id}/live`}>
                          Live
                        </Link>
                        <Link className="btn btn-sm" to={`/sessions/${s.id}/report`}>
                          Report
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {open ? (
        <GlassModal
          title="Schedule session"
          onClose={() => {
            setOpen(false);
          }}
        >
          <form className="stack" onSubmit={(e) => void createSession(e)}>
            {err ? <div className="banner">{err}</div> : null}
            <label className="field">
              <span className="field-label">Cohort</span>
              <select
                className="select"
                value={cohortId || cohorts.data?.items[0]?.id || ''}
                onChange={(e) => {
                  setCohortId(e.target.value);
                }}
              >
                {(cohorts.data?.items ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <GlassInput
              label="Session title"
              required
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
              }}
              placeholder="Module 4 — Lab Session"
            />
            <GlassInput
              label="Start"
              type="datetime-local"
              required
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
              }}
            />
            <GlassInput
              label="End"
              type="datetime-local"
              required
              value={end}
              onChange={(e) => {
                setEnd(e.target.value);
              }}
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <GlassButton
                type="button"
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </GlassButton>
              <GlassButton type="submit" variant="primary">
                Create session
              </GlassButton>
            </div>
          </form>
        </GlassModal>
      ) : null}
    </div>
  );
}
