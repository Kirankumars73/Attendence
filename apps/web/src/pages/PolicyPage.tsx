import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_POLICY, type Policy } from '@presence/shared';
import { apiFetch } from '../api/client';
import { GlassButton, GlassCard, GlassInput, Skeleton } from '../components/glass';

export function PolicyPage() {
  const { cohortId } = useParams();
  const qc = useQueryClient();
  const endpoint = cohortId ? `/v1/cohorts/${cohortId}/policy` : '/v1/policies/default';

  const query = useQuery({
    queryKey: ['policy', cohortId ?? 'default'],
    queryFn: () => apiFetch<{ version: number; policy: Policy; source: string }>(endpoint),
  });

  const [form, setForm] = useState<Policy>(DEFAULT_POLICY);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (query.data?.policy) {
      setForm(query.data.policy);
    }
  }, [query.data]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    const res = await apiFetch<{ version: number }>(endpoint, {
      method: 'PUT',
      body: JSON.stringify(form),
    });
    setSavedMsg(`Saved policy version ${res.version}. Applies to future sessions.`);
    void qc.invalidateQueries({ queryKey: ['policy', cohortId ?? 'default'] });
  };

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">{cohortId ? 'Cohort Policy' : 'Global Default Policy'}</h1>
          <p className="page-subtitle">
            Snapshots are frozen at session start so edits never rewrite past attendance.
          </p>
        </div>
      </div>

      {savedMsg ? <div className="banner">{savedMsg}</div> : null}

      <GlassCard>
        {query.isLoading ? (
          <Skeleton height={160} />
        ) : (
          <form className="stack" onSubmit={(e) => void handleSave(e)}>
            <div className="grid-2">
              <GlassInput
                label="Default scan interval (s)"
                type="number"
                value={form.scanIntervalS}
                onChange={(e) => {
                  setForm({ ...form, scanIntervalS: Number(e.target.value) });
                }}
              />
              <GlassInput
                label="Gap tolerance (s)"
                type="number"
                value={form.gapToleranceS}
                onChange={(e) => {
                  setForm({ ...form, gapToleranceS: Number(e.target.value) });
                }}
              />
              <GlassInput
                label="Min trainee scan interval (s)"
                type="number"
                value={form.minScanIntervalS}
                onChange={(e) => {
                  setForm({ ...form, minScanIntervalS: Number(e.target.value) });
                }}
              />
              <GlassInput
                label="Max trainee scan interval (s)"
                type="number"
                value={form.maxScanIntervalS}
                onChange={(e) => {
                  setForm({ ...form, maxScanIntervalS: Number(e.target.value) });
                }}
              />
              <GlassInput
                label="Present threshold (%)"
                type="number"
                value={form.presentThresholdPct}
                onChange={(e) => {
                  setForm({ ...form, presentThresholdPct: Number(e.target.value) });
                }}
              />
              <GlassInput
                label="Absent below (%)"
                type="number"
                value={form.absentBelowPct}
                onChange={(e) => {
                  setForm({ ...form, absentBelowPct: Number(e.target.value) });
                }}
              />
              <GlassInput
                label="Late grace (min)"
                type="number"
                value={form.lateGraceMin}
                onChange={(e) => {
                  setForm({ ...form, lateGraceMin: Number(e.target.value) });
                }}
              />
              <GlassInput
                label="Early-leave grace (min)"
                type="number"
                value={form.earlyLeaveGraceMin}
                onChange={(e) => {
                  setForm({ ...form, earlyLeaveGraceMin: Number(e.target.value) });
                }}
              />
            </div>

            <label className="row" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.allowCustomScanInterval}
                onChange={(e) => {
                  setForm({ ...form, allowCustomScanInterval: e.target.checked });
                }}
              />
              <span>Allow trainees to customize their scan interval inside min/max bounds</span>
            </label>

            <label className="row" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.requireRelayCode}
                onChange={(e) => {
                  setForm({ ...form, requireRelayCode: e.target.checked });
                }}
              />
              <span>
                Require on-screen rotating 6-digit relay code (anti-relay second factor, B2)
              </span>
            </label>

            <label className="row" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.autoDetectOutages}
                onChange={(e) => {
                  setForm({ ...form, autoDetectOutages: e.target.checked });
                }}
              />
              <span>Auto-detect beacon outages at finalization</span>
            </label>

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <GlassButton type="submit" variant="primary">
                Save policy
              </GlassButton>
            </div>
          </form>
        )}
      </GlassCard>
    </div>
  );
}
