import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveSession } from '../api/useLiveStream';
import { apiFetch } from '../api/client';
import { GlassButton, GlassCard, GlassInput, LiveDot, Skeleton } from '../components/glass';

export function SessionLivePage() {
  const { sessionId } = useParams();
  const { snapshot, connected, error, refresh } = useLiveSession(sessionId);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'detected' | 'not_detected' | 'bt_off'>('all');

  const filtered = (snapshot?.roster ?? []).filter((r) => {
    const q = search.trim().toLowerCase();
    if (q && !r.fullName.toLowerCase().includes(q) && !r.externalId.toLowerCase().includes(q)) {
      return false;
    }
    if (filter === 'all') return true;
    return r.liveState === filter;
  });

  const action = async (verb: 'pause' | 'resume' | 'end' | 'reopen') => {
    if (!sessionId) return;
    await apiFetch(`/v1/sessions/${sessionId}/${verb}`, { method: 'POST' });
    await refresh();
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">{snapshot?.title ?? 'Live Session'}</h1>
          <p className="page-subtitle">
            {connected ? 'Live stream connected' : 'Polling fallback active'} · State:{' '}
            {snapshot?.state ?? '—'}
          </p>
        </div>
        <div className="row">
          {snapshot?.state === 'live' ? (
            <>
              <GlassButton onClick={() => void action('pause')}>Pause</GlassButton>
              <GlassButton variant="destructive" onClick={() => void action('end')}>
                End session
              </GlassButton>
            </>
          ) : null}
          {snapshot?.state === 'paused' ? (
            <GlassButton variant="primary" onClick={() => void action('resume')}>
              Resume
            </GlassButton>
          ) : null}
          {sessionId ? (
            <Link className="btn" to={`/sessions/${sessionId}/report`}>
              View report
            </Link>
          ) : null}
        </div>
      </div>

      {error ? <div className="banner">△ {error}</div> : null}

      {snapshot?.beaconSilent ? (
        <div className="banner" role="alert">
          <span aria-hidden="true">△</span> Beacon silent — no heartbeat received from the trainer
          host. Time during outages is excluded from attendance.
        </div>
      ) : null}

      {snapshot?.currentRelayCode ? (
        <GlassCard>
          <div className="between">
            <div>
              <div className="field-label">On-screen rotating relay code (30s)</div>
              <div className="muted" style={{ fontSize: 12 }}>
                {snapshot.requireRelayCode
                  ? 'Required by cohort policy to counter relay attacks.'
                  : 'Optional second factor — trainees can enter this code to verify room presence.'}
              </div>
            </div>
            <div
              className="relay-code-box"
              aria-label={`Verification code ${snapshot.currentRelayCode.code}`}
            >
              {snapshot.currentRelayCode.code}
            </div>
          </div>
        </GlassCard>
      ) : null}

      <div className="grid-4">
        <GlassCard compact>
          <div className="stat-value">{snapshot?.counts.detected ?? 0}</div>
          <div className="stat-label">Detected</div>
        </GlassCard>
        <GlassCard compact>
          <div className="stat-value">{snapshot?.counts.recentlySeen ?? 0}</div>
          <div className="stat-label">Recently seen</div>
        </GlassCard>
        <GlassCard compact>
          <div className="stat-value">{snapshot?.counts.notDetected ?? 0}</div>
          <div className="stat-label">Not detected</div>
        </GlassCard>
        <GlassCard compact>
          <div className="stat-value">{snapshot?.counts.btOff ?? 0}</div>
          <div className="stat-label">Bluetooth off</div>
        </GlassCard>
      </div>

      <GlassCard className="stack">
        <div className="between">
          <div style={{ minWidth: 240, flex: 1, maxWidth: 360 }}>
            <GlassInput
              placeholder="Search name or ID…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
              }}
            />
          </div>
          <div className="row">
            {(['all', 'detected', 'not_detected', 'bt_off'] as const).map((k) => (
              <GlassButton
                key={k}
                size="sm"
                variant={filter === k ? 'primary' : 'secondary'}
                onClick={() => {
                  setFilter(k);
                }}
              >
                {k.replace('_', ' ')}
              </GlassButton>
            ))}
          </div>
        </div>

        {!snapshot ? (
          <Skeleton height={120} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Trainee</th>
                  <th>Live state</th>
                  <th>Last seen</th>
                  <th>RSSI</th>
                  <th>Code</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.traineeId}>
                    <td className="mono">{r.externalId}</td>
                    <td>{r.fullName}</td>
                    <td>
                      <LiveDot state={r.liveState} />
                    </td>
                    <td className="tabular muted">
                      {r.lastSeenAt ? new Date(r.lastSeenAt).toLocaleTimeString() : '—'}
                    </td>
                    <td className="tabular muted">
                      {r.lastRssi !== null ? `${r.lastRssi} dBm` : '—'}
                    </td>
                    <td className="muted">{r.relayCodeVerified ? '✓ Verified' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
