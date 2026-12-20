import { useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, downloadCsv } from '../api/client';
import {
  FlagTag,
  GlassButton,
  GlassCard,
  GlassModal,
  Skeleton,
  StatusChip,
  Timeline,
} from '../components/glass';

interface ReportRecord {
  traineeId: string;
  externalId: string;
  fullName: string;
  computedStatus: string;
  overrideStatus: string | null;
  effectiveStatus: string;
  overrideReason: string | null;
  percent: number;
  flags: string[];
  relayCodeVerified: boolean;
  intervals: Array<{ startsAt: string; endsAt: string }>;
}

interface ReportResponse {
  session: {
    id: string;
    title: string;
    state: string;
    provisional: boolean;
    startedAt: string | null;
    endedAt: string | null;
    breaks: Array<{ startsAt: string; endsAt: string }>;
    outages: Array<{ startsAt: string; endsAt: string }>;
  };
  records: ReportRecord[];
}

export function SessionReportPage() {
  const { sessionId } = useParams();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ReportRecord | null>(null);
  const [status, setStatus] = useState<'present' | 'partial' | 'absent' | 'excused'>('present');
  const [reason, setReason] = useState('');

  const query = useQuery({
    queryKey: ['report', sessionId],
    enabled: Boolean(sessionId),
    queryFn: () => apiFetch<ReportResponse>(`/v1/sessions/${sessionId}/report`),
  });

  const submitOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionId || !editing) return;
    await apiFetch(`/v1/sessions/${sessionId}/attendance/${editing.traineeId}/override`, {
      method: 'POST',
      body: JSON.stringify({ status, reason }),
    });
    setEditing(null);
    setReason('');
    void qc.invalidateQueries({ queryKey: ['report', sessionId] });
  };

  const recompute = async () => {
    if (!sessionId) return;
    await apiFetch(`/v1/sessions/${sessionId}/recompute`, {
      method: 'POST',
      body: JSON.stringify({ useCurrentCohortPolicy: false }),
    });
    void qc.invalidateQueries({ queryKey: ['report', sessionId] });
  };

  const startMs = query.data?.session.startedAt ? Date.parse(query.data.session.startedAt) : 0;
  const endMs = query.data?.session.endedAt
    ? Date.parse(query.data.session.endedAt)
    : startMs + 3600_000;

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">{query.data?.session.title ?? 'Session Report'}</h1>
          <p className="page-subtitle">
            {query.data?.session.provisional
              ? 'Provisional — awaiting finalization grace window'
              : 'Finalized'}
          </p>
        </div>
        <div className="row">
          <GlassButton onClick={() => void recompute()}>Recompute</GlassButton>
          <GlassButton
            variant="primary"
            onClick={() =>
              sessionId
                ? void downloadCsv(
                    `/v1/sessions/${sessionId}/export.csv`,
                    `session-${sessionId}.csv`,
                  )
                : undefined
            }
          >
            Export CSV
          </GlassButton>
        </div>
      </div>

      <GlassCard>
        {query.isLoading ? (
          <Skeleton height={120} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Trainee</th>
                  <th>Effective</th>
                  <th>Computed</th>
                  <th>%</th>
                  <th>Timeline</th>
                  <th>Flags</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(query.data?.records ?? []).map((r) => (
                  <tr key={r.traineeId}>
                    <td className="mono">{r.externalId}</td>
                    <td>{r.fullName}</td>
                    <td>
                      <StatusChip status={r.effectiveStatus} />
                    </td>
                    <td className="muted">{r.computedStatus}</td>
                    <td className="tabular">{r.percent.toFixed(2)}%</td>
                    <td>
                      <Timeline
                        startMs={startMs}
                        endMs={endMs}
                        intervals={r.intervals}
                        breaks={query.data?.session.breaks ?? []}
                        outages={query.data?.session.outages ?? []}
                      />
                    </td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        {r.flags.map((f) => (
                          <FlagTag key={f} flag={f} />
                        ))}
                      </div>
                    </td>
                    <td>
                      <GlassButton
                        size="sm"
                        onClick={() => {
                          setEditing(r);
                          setStatus(
                            r.effectiveStatus as 'present' | 'partial' | 'absent' | 'excused',
                          );
                        }}
                      >
                        Override
                      </GlassButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {editing ? (
        <GlassModal
          title={`Override — ${editing.fullName}`}
          onClose={() => {
            setEditing(null);
          }}
        >
          <form className="stack" onSubmit={(e) => void submitOverride(e)}>
            <label className="field">
              <span className="field-label">Status</span>
              <select
                className="select"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as 'present' | 'partial' | 'absent' | 'excused');
                }}
              >
                <option value="present">Present</option>
                <option value="partial">Partial</option>
                <option value="absent">Absent</option>
                <option value="excused">Excused</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Mandatory reason (audited)</span>
              <textarea
                className="textarea"
                required
                minLength={3}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                }}
                placeholder="Verified in person after dead battery."
              />
            </label>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <GlassButton
                type="button"
                onClick={() => {
                  setEditing(null);
                }}
              >
                Cancel
              </GlassButton>
              <GlassButton type="submit" variant="primary">
                Save override
              </GlassButton>
            </div>
          </form>
        </GlassModal>
      ) : null}
    </div>
  );
}
