import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../api/client';
import { GlassCard, Skeleton } from '../components/glass';

interface AuditRow {
  id: string;
  actorType: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
}

export function AuditPage() {
  const query = useQuery({
    queryKey: ['audit'],
    queryFn: () => apiFetch<{ items: AuditRow[] }>('/v1/audit?limit=100'),
  });

  return (
    <div className="stack">
      <div className="page-header">
        <div>
          <h1 className="page-title">Audit Log</h1>
          <p className="page-subtitle">
            Append-only trail of state-changing actions across the system.
          </p>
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
                  <th>Timestamp</th>
                  <th>Action</th>
                  <th>Actor</th>
                  <th>Entity</th>
                </tr>
              </thead>
              <tbody>
                {(query.data?.items ?? []).map((row) => (
                  <tr key={row.id}>
                    <td className="tabular muted">{new Date(row.createdAt).toLocaleString()}</td>
                    <td className="mono">{row.action}</td>
                    <td className="muted">
                      {row.actorType}:{row.actorId.slice(0, 8)}
                    </td>
                    <td className="muted">
                      {row.entityType}:{row.entityId.slice(0, 8)}
                    </td>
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
