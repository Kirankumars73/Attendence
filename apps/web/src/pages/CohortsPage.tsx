import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassModal,
  Skeleton,
} from '../components/glass';

interface Cohort {
  id: string;
  name: string;
  timezone: string;
  status: string;
  _count?: { trainees: number; sessions: number };
}

export function CohortsPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
  );
  const [err, setErr] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['cohorts'],
    queryFn: () => apiFetch<{ items: Cohort[] }>('/v1/cohorts?limit=100'),
  });

  const create = useMutation({
    mutationFn: () =>
      apiFetch<Cohort>('/v1/cohorts', {
        method: 'POST',
        body: JSON.stringify({ name, timezone }),
      }),
    onSuccess: () => {
      setOpen(false);
      setName('');
      setErr(null);
      void qc.invalidateQueries({ queryKey: ['cohorts'] });
    },
    onError: (e) => {
      setErr(e instanceof Error ? e.message : 'Could not create cohort');
    },
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">Cohorts</h1>
          <p className="page-subtitle">Manage groups, rosters, policies, and summaries.</p>
        </div>
        <GlassButton
          variant="primary"
          onClick={() => {
            setOpen(true);
          }}
        >
          New cohort
        </GlassButton>
      </div>

      {query.isLoading ? (
        <GlassCard>
          <Skeleton height={48} />
        </GlassCard>
      ) : !query.data?.items.length ? (
        <EmptyState
          title="No cohorts yet"
          description="Create your first cohort to import trainees and schedule BLE attendance sessions."
          action={
            <GlassButton
              variant="primary"
              onClick={() => {
                setOpen(true);
              }}
            >
              Create cohort
            </GlassButton>
          }
        />
      ) : (
        <div className="grid-2">
          {query.data.items.map((c) => (
            <GlassCard key={c.id} className="stack">
              <div className="between">
                <h2 style={{ margin: 0, fontSize: 20 }}>{c.name}</h2>
                <span className="flag-tag">{c.timezone}</span>
              </div>
              <div className="row muted tabular">
                <span>{c._count?.trainees ?? 0} trainees</span>
                <span>·</span>
                <span>{c._count?.sessions ?? 0} sessions</span>
              </div>
              <div className="row">
                <Link className="btn btn-sm btn-primary" to={`/cohorts/${c.id}/roster`}>
                  Roster & codes
                </Link>
                <Link className="btn btn-sm" to={`/cohorts/${c.id}/summary`}>
                  Summary
                </Link>
                <Link className="btn btn-sm" to={`/cohorts/${c.id}/policy`}>
                  Policy
                </Link>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {open ? (
        <GlassModal
          title="Create cohort"
          onClose={() => {
            setOpen(false);
          }}
        >
          <form className="stack" onSubmit={onSubmit}>
            {err ? <div className="banner">{err}</div> : null}
            <GlassInput
              label="Cohort name"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              placeholder="Frontend Engineering Batch 12"
            />
            <GlassInput
              label="IANA Timezone"
              required
              value={timezone}
              onChange={(e) => {
                setTimezone(e.target.value);
              }}
              placeholder="Asia/Kolkata"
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
              <GlassButton type="submit" variant="primary" disabled={create.isPending}>
                Create
              </GlassButton>
            </div>
          </form>
        </GlassModal>
      ) : null}
    </div>
  );
}
