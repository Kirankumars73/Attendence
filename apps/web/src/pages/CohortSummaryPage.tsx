import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, downloadCsv } from '../api/client';
import { GlassButton, GlassCard, Skeleton } from '../components/glass';

interface SummaryResponse {
  cohortId: string;
  sessionCount: number;
  trainees: Array<{
    traineeId: string;
    externalId: string;
    fullName: string;
    status: string;
    sessionsRecorded: number;
    sessionsAttended: number;
    lateCount: number;
    avgPercent: number;
  }>;
}

export function CohortSummaryPage() {
  const { cohortId } = useParams();
  const query = useQuery({
    queryKey: ['cohort-summary', cohortId],
    enabled: Boolean(cohortId),
    queryFn: () => apiFetch<SummaryResponse>(`/v1/cohorts/${cohortId}/summary`),
  });

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">Cohort Summary</h1>
          <p className="page-subtitle">
            {query.data?.sessionCount ?? 0} completed sessions aggregated per trainee.
          </p>
        </div>
        <GlassButton
          variant="primary"
          onClick={() =>
            cohortId
              ? void downloadCsv(
                  `/v1/cohorts/${cohortId}/export.csv`,
                  `cohort-${cohortId}-summary.csv`,
                )
              : undefined
          }
        >
          Export CSV
        </GlassButton>
      </div>

      <GlassCard>
        {query.isLoading ? (
          <Skeleton height={100} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Trainee</th>
                  <th>Attended</th>
                  <th>Late</th>
                  <th>Average %</th>
                </tr>
              </thead>
              <tbody>
                {(query.data?.trainees ?? []).map((t) => (
                  <tr key={t.traineeId}>
                    <td className="mono">{t.externalId}</td>
                    <td>{t.fullName}</td>
                    <td className="tabular">
                      {t.sessionsAttended} / {t.sessionsRecorded}
                    </td>
                    <td className="tabular muted">{t.lateCount}</td>
                    <td className="tabular">{t.avgPercent.toFixed(2)}%</td>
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
