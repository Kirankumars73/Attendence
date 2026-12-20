import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { GlassButton, GlassCard, GlassInput, GlassModal, Skeleton } from '../components/glass';

interface TrainerRow {
  id: string;
  email: string;
  name: string;
  status: string;
  lastLoginAt: string | null;
}

export function TrainersPage() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const query = useQuery({
    queryKey: ['trainers'],
    queryFn: () => apiFetch<{ items: TrainerRow[] }>('/v1/trainers?limit=100'),
  });

  const create = async (e: FormEvent) => {
    e.preventDefault();
    await apiFetch('/v1/trainers', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    setOpen(false);
    setName('');
    setEmail('');
    setPassword('');
    void qc.invalidateQueries({ queryKey: ['trainers'] });
  };

  const disable = async (id: string) => {
    await apiFetch(`/v1/trainers/${id}/disable`, { method: 'POST' });
    void qc.invalidateQueries({ queryKey: ['trainers'] });
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">Trainers</h1>
          <p className="page-subtitle">Admin accounts management and access revocation.</p>
        </div>
        <GlassButton
          variant="primary"
          onClick={() => {
            setOpen(true);
          }}
        >
          Add trainer
        </GlassButton>
      </div>
      <GlassCard>
        {query.isLoading ? (
          <Skeleton height={80} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(query.data?.items ?? []).map((t) => (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td className="muted">{t.email}</td>
                    <td>
                      <span className="flag-tag">{t.status}</span>
                    </td>
                    <td>
                      {t.status === 'active' ? (
                        <GlassButton
                          size="sm"
                          variant="destructive"
                          onClick={() => void disable(t.id)}
                        >
                          Disable
                        </GlassButton>
                      ) : null}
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
          title="Add trainer"
          onClose={() => {
            setOpen(false);
          }}
        >
          <form className="stack" onSubmit={(e) => void create(e)}>
            <GlassInput
              label="Name"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
            <GlassInput
              label="Email"
              type="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
              }}
            />
            <GlassInput
              label="Initial password (min 12 chars)"
              type="password"
              required
              minLength={12}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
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
                Create
              </GlassButton>
            </div>
          </form>
        </GlassModal>
      ) : null}
    </div>
  );
}
