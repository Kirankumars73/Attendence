import { CONSENT_VERSION } from '@presence/shared';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { GlassCard } from '../components/glass';

export function PrivacyPage() {
  const retention = useQuery({
    queryKey: ['retention'],
    queryFn: () =>
      apiFetch<{
        retentionSightingsDays: number;
        retentionRecordsMonths: number;
        enrollCodeTtlHours: number;
      }>('/v1/privacy/retention'),
    retry: false,
  });

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">Privacy & Retention</h1>
          <p className="page-subtitle">
            DPDP Act 2023 & EU GDPR engineering posture · Consent {CONSENT_VERSION}
          </p>
        </div>
      </div>

      <GlassCard className="stack">
        <h2 style={{ margin: 0, fontSize: 18 }}>Data Minimization</h2>
        <p className="muted" style={{ margin: 0 }}>
          Presence never collects GPS/location coordinates, Bluetooth or Wi-Fi MAC addresses,
          contacts, advertising IDs, or other apps&apos; data. Scanning runs strictly inside
          scheduled/live session windows.
        </p>
      </GlassCard>

      <GlassCard className="stack">
        <h2 style={{ margin: 0, fontSize: 18 }}>Retention Settings</h2>
        <div className="grid-4">
          <div>
            <div className="stat-value">{retention.data?.retentionSightingsDays ?? 30}d</div>
            <div className="stat-label">Raw sightings</div>
          </div>
          <div>
            <div className="stat-value">{retention.data?.retentionRecordsMonths ?? 12}mo</div>
            <div className="stat-label">Attendance & audit</div>
          </div>
          <div>
            <div className="stat-value">{retention.data?.enrollCodeTtlHours ?? 72}h</div>
            <div className="stat-label">Enrollment code TTL</div>
          </div>
        </div>
      </GlassCard>
    </div>
  );
}
