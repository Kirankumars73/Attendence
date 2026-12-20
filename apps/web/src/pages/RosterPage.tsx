import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { GlassButton, GlassCard, GlassInput, GlassModal, Skeleton } from '../components/glass';

interface TraineeRow {
  id: string;
  externalId: string;
  fullName: string;
  email: string | null;
  status: string;
  devices: Array<{
    id: string;
    platform: string;
    osVersion: string;
    apiLevel: number | null;
    preferredScanIntervalS: number | null;
  }>;
}

interface CodeSheetItem {
  traineeId: string;
  externalId: string;
  fullName: string;
  code: string;
  expiresAt: string;
}

export function RosterPage() {
  const { cohortId } = useParams();
  const qc = useQueryClient();
  const [quickOpen, setQuickOpen] = useState(false);
  const [externalId, setExternalId] = useState('');
  const [fullName, setFullName] = useState('');
  const [issuedCode, setIssuedCode] = useState<{ name: string; code: string } | null>(null);
  const [sheet, setSheet] = useState<CodeSheetItem[] | null>(null);
  const [csvPreview, setCsvPreview] = useState<{
    file: File;
    summary: { total: number; created: number; duplicate: number; invalid: number };
    rows: Array<{
      line: number;
      externalId: string;
      fullName: string;
      status: string;
      reason?: string;
    }>;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['trainees', cohortId],
    enabled: Boolean(cohortId),
    queryFn: () => apiFetch<{ items: TraineeRow[] }>(`/v1/cohorts/${cohortId}/trainees?limit=200`),
  });

  const handleQuickAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!cohortId) return;
    const res = await apiFetch<{ trainee: TraineeRow; enrollmentCode: { code: string } }>(
      `/v1/cohorts/${cohortId}/trainees`,
      {
        method: 'POST',
        body: JSON.stringify({ externalId, fullName }),
      },
    );
    setIssuedCode({ name: res.trainee.fullName, code: res.enrollmentCode.code });
    setQuickOpen(false);
    setExternalId('');
    setFullName('');
    void qc.invalidateQueries({ queryKey: ['trainees', cohortId] });
  };

  const handleCsvPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !cohortId) return;
    const fd = new FormData();
    fd.append('file', file);
    const preview = await apiFetch<{
      summary: { total: number; created: number; duplicate: number; invalid: number };
      rows: Array<{
        line: number;
        externalId: string;
        fullName: string;
        status: string;
        reason?: string;
      }>;
    }>(`/v1/cohorts/${cohortId}/trainees/import?dryRun=true`, { method: 'POST', body: fd });
    setCsvPreview({ file, ...preview });
    e.target.value = '';
  };

  const commitCsv = async () => {
    if (!csvPreview || !cohortId) return;
    const fd = new FormData();
    fd.append('file', csvPreview.file);
    await apiFetch(`/v1/cohorts/${cohortId}/trainees/import?dryRun=false`, {
      method: 'POST',
      body: fd,
    });
    setCsvPreview(null);
    setToast('Roster imported.');
    void qc.invalidateQueries({ queryKey: ['trainees', cohortId] });
  };

  const reissue = async (t: TraineeRow) => {
    const res = await apiFetch<{ code: string }>(`/v1/trainees/${t.id}/enrollment-code`, {
      method: 'POST',
      body: JSON.stringify({ revokeExisting: true }),
    });
    setIssuedCode({ name: t.fullName, code: res.code });
    void qc.invalidateQueries({ queryKey: ['trainees', cohortId] });
  };

  const loadCodeSheet = async () => {
    if (!cohortId) return;
    const res = await apiFetch<{ items: CodeSheetItem[] }>(
      `/v1/cohorts/${cohortId}/enrollment-codes/sheet`,
    );
    setSheet(res.items);
  };

  return (
    <div className="stack">
      <div className="page-header no-print">
        <div>
          <h1 className="page-title">Roster & Enrollment Codes</h1>
          <p className="page-subtitle">
            Import CSV rosters, add walk-ins, and print enrollment sheets.
          </p>
        </div>
        <div className="row">
          <label className="btn">
            Import CSV
            <input
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={(e) => void handleCsvPick(e)}
            />
          </label>
          <GlassButton onClick={() => void loadCodeSheet()}>Generate code sheet</GlassButton>
          <GlassButton
            variant="primary"
            onClick={() => {
              setQuickOpen(true);
            }}
          >
            Quick-add trainee
          </GlassButton>
        </div>
      </div>

      {toast ? <div className="banner no-print">{toast}</div> : null}

      {sheet ? (
        <GlassCard className="stack">
          <div className="between no-print">
            <h2 style={{ margin: 0, fontSize: 18 }}>Printable Enrollment Code Sheet</h2>
            <div className="row">
              <GlassButton
                variant="primary"
                onClick={() => {
                  window.print();
                }}
              >
                Print sheet
              </GlassButton>
              <GlassButton
                onClick={() => {
                  setSheet(null);
                }}
              >
                Close
              </GlassButton>
            </div>
          </div>
          {sheet.length === 0 ? (
            <p className="muted">All active trainees already have an enrolled device.</p>
          ) : (
            <div className="code-sheet-grid">
              {sheet.map((item) => (
                <div className="code-sheet-cell" key={item.traineeId}>
                  <span style={{ fontWeight: 600 }}>{item.fullName}</span>
                  <span className="muted mono">{item.externalId}</span>
                  <span className="code-sheet-code">{item.code}</span>
                  <span className="subtle" style={{ fontSize: 11 }}>
                    Expires {new Date(item.expiresAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      ) : null}

      <GlassCard className="no-print">
        {query.isLoading ? (
          <Skeleton height={80} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>External ID</th>
                  <th>Name</th>
                  <th>Device</th>
                  <th>Scan interval</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(query.data?.items ?? []).map((t) => {
                  const dev = t.devices[0];
                  return (
                    <tr key={t.id}>
                      <td className="mono">{t.externalId}</td>
                      <td>{t.fullName}</td>
                      <td className="muted">
                        {dev
                          ? `${dev.platform} ${dev.osVersion}${dev.apiLevel ? ` (API ${dev.apiLevel})` : ''}`
                          : 'Not enrolled'}
                      </td>
                      <td className="tabular muted">
                        {dev?.preferredScanIntervalS ? `${dev.preferredScanIntervalS}s` : 'Default'}
                      </td>
                      <td>
                        <span className="flag-tag">{t.status}</span>
                      </td>
                      <td>
                        <GlassButton size="sm" onClick={() => void reissue(t)}>
                          Reissue code
                        </GlassButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {quickOpen ? (
        <GlassModal
          title="Quick-add trainee"
          onClose={() => {
            setQuickOpen(false);
          }}
        >
          <form className="stack" onSubmit={(e) => void handleQuickAdd(e)}>
            <GlassInput
              label="External ID"
              required
              value={externalId}
              onChange={(e) => {
                setExternalId(e.target.value);
              }}
              placeholder="TRN-031"
            />
            <GlassInput
              label="Full name"
              required
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
              }}
              placeholder="Rhea Kapoor"
            />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <GlassButton
                type="button"
                onClick={() => {
                  setQuickOpen(false);
                }}
              >
                Cancel
              </GlassButton>
              <GlassButton type="submit" variant="primary">
                Add & issue code
              </GlassButton>
            </div>
          </form>
        </GlassModal>
      ) : null}

      {issuedCode ? (
        <GlassModal
          title={`Enrollment code — ${issuedCode.name}`}
          onClose={() => {
            setIssuedCode(null);
          }}
        >
          <p className="muted" style={{ margin: 0 }}>
            Share this single-use code with the trainee. It expires in 72 hours.
          </p>
          <div className="relay-code-box" style={{ textAlign: 'center', padding: 16 }}>
            {issuedCode.code}
          </div>
          <GlassButton
            variant="primary"
            onClick={() => {
              setIssuedCode(null);
            }}
          >
            Done
          </GlassButton>
        </GlassModal>
      ) : null}

      {csvPreview ? (
        <GlassModal
          title="CSV import dry-run preview"
          onClose={() => {
            setCsvPreview(null);
          }}
        >
          <div className="row tabular">
            <span className="flag-tag">Total: {csvPreview.summary.total}</span>
            <span className="flag-tag">Create: {csvPreview.summary.created}</span>
            <span className="flag-tag">Duplicate: {csvPreview.summary.duplicate}</span>
            <span className="flag-tag">Invalid: {csvPreview.summary.invalid}</span>
          </div>
          <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Line</th>
                  <th>ID</th>
                  <th>Name</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.rows.map((r) => (
                  <tr key={r.line}>
                    <td className="tabular">{r.line}</td>
                    <td className="mono">{r.externalId}</td>
                    <td>{r.fullName}</td>
                    <td className="muted">
                      {r.status}
                      {r.reason ? ` — ${r.reason}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <GlassButton
              onClick={() => {
                setCsvPreview(null);
              }}
            >
              Cancel
            </GlassButton>
            <GlassButton
              variant="primary"
              disabled={csvPreview.summary.created === 0}
              onClick={() => void commitCsv()}
            >
              Commit import
            </GlassButton>
          </div>
        </GlassModal>
      ) : null}
    </div>
  );
}
