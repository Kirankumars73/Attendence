import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react';

export function GlassCard({
  children,
  className = '',
  compact = false,
}: {
  children: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div className={`glass ${compact ? 'glass-card-compact' : 'glass-card'} ${className}`}>
      {children}
    </div>
  );
}

export function GlassButton({
  variant = 'secondary',
  size = 'md',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'destructive';
  size?: 'sm' | 'md';
}) {
  const v =
    variant === 'primary' ? 'btn-primary' : variant === 'destructive' ? 'btn-destructive' : '';
  const s = size === 'sm' ? 'btn-sm' : '';
  return <button className={`btn ${v} ${s} ${className}`} {...props} />;
}

export function GlassInput({
  label,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label className="field">
      {label ? <span className="field-label">{label}</span> : null}
      <input className={`input ${className}`} {...props} />
    </label>
  );
}

export function GlassModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="glass modal-card stack">
        <div className="between">
          <h2 style={{ margin: 0, fontSize: 20 }}>{title}</h2>
          <GlassButton size="sm" onClick={onClose} aria-label="Close dialog">
            Close
          </GlassButton>
        </div>
        {children}
      </div>
    </div>
  );
}

export function StatusChip({
  status,
}: {
  status: 'present' | 'partial' | 'absent' | 'excused' | (string & {});
}) {
  if (status === 'present') {
    return (
      <span className="chip chip-present" aria-label="Status: Present">
        <span aria-hidden="true">✓</span> Present
      </span>
    );
  }
  if (status === 'partial') {
    return (
      <span className="chip chip-partial" aria-label="Status: Partial">
        <span aria-hidden="true">◐</span> Partial
      </span>
    );
  }
  if (status === 'excused') {
    return (
      <span className="chip chip-excused" aria-label="Status: Excused">
        <span aria-hidden="true">◇</span> Excused
      </span>
    );
  }
  return (
    <span className="chip chip-absent" aria-label={`Status: ${status}`}>
      <span aria-hidden="true">×</span> {status === 'absent' ? 'Absent' : status}
    </span>
  );
}

export function FlagTag({ flag }: { flag: string }) {
  const map: Record<string, { icon: string; label: string }> = {
    late: { icon: '◷', label: 'Late' },
    leftEarly: { icon: '→', label: 'Left early' },
    weakSignal: { icon: '▂', label: 'Weak signal' },
    deviceIssue: { icon: '!', label: 'Device issue' },
    unverifiedOnly: { icon: '?', label: 'Unverified' },
    delayedUpload: { icon: '↻', label: 'Delayed upload' },
    lateAdded: { icon: '+', label: 'Late added' },
    notEnrolled: { icon: '○', label: 'Not enrolled' },
    silentDevice: { icon: '☾', label: 'Silent device' },
    noActiveTime: { icon: '—', label: 'No active time' },
    relayUnverified: { icon: '⌘', label: 'Code unverified' },
    suspiciousConstantRssi: { icon: '△', label: 'Constant RSSI' },
  };
  const entry = map[flag] ?? { icon: '•', label: flag };
  return (
    <span className="flag-tag">
      <span aria-hidden="true">{entry.icon}</span> {entry.label}
    </span>
  );
}

export function LiveDot({ state }: { state: string }) {
  if (state === 'detected') {
    return (
      <span className="row" style={{ gap: 8 }}>
        <span className="live-dot live-dot-detected" aria-hidden="true" />
        <span>Detected</span>
      </span>
    );
  }
  if (state === 'recently_seen') {
    return (
      <span className="row" style={{ gap: 8 }}>
        <span className="live-dot live-dot-recent" aria-hidden="true" />
        <span>Recently seen</span>
      </span>
    );
  }
  if (state === 'bt_off') {
    return <span className="muted">⊘ Bluetooth off</span>;
  }
  if (state === 'silent_device') {
    return <span className="muted">☾ Silent device</span>;
  }
  if (state === 'beacon_silent') {
    return <span className="muted">△ Beacon silent</span>;
  }
  if (state === 'no_device') {
    return <span className="muted">○ No device</span>;
  }
  return (
    <span className="row muted" style={{ gap: 8 }}>
      <span className="live-dot live-dot-none" aria-hidden="true" />
      <span>Not detected</span>
    </span>
  );
}

export function Timeline({
  startMs,
  endMs,
  intervals,
  breaks = [],
  outages = [],
}: {
  startMs: number;
  endMs: number;
  intervals: Array<{ startsAt: string; endsAt: string }>;
  breaks?: Array<{ startsAt: string; endsAt: string }>;
  outages?: Array<{ startsAt: string; endsAt: string }>;
}) {
  const span = Math.max(1, endMs - startMs);
  const pct = (iso: string) =>
    Math.min(100, Math.max(0, ((Date.parse(iso) - startMs) / span) * 100));

  return (
    <div className="timeline" role="img" aria-label="Presence timeline">
      {breaks.map((b, i) => {
        const left = pct(b.startsAt);
        const right = pct(b.endsAt);
        return (
          <div
            key={`b-${i}`}
            className="timeline-seg-break"
            style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }}
          />
        );
      })}
      {outages.map((o, i) => {
        const left = pct(o.startsAt);
        const right = pct(o.endsAt);
        return (
          <div
            key={`o-${i}`}
            className="timeline-seg-outage"
            style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%` }}
          />
        );
      })}
      {intervals.map((iv, i) => {
        const left = pct(iv.startsAt);
        const right = pct(iv.endsAt);
        return (
          <div
            key={`iv-${i}`}
            className="timeline-seg-present"
            style={{ left: `${left}%`, width: `${Math.max(0.5, right - left)}%` }}
          />
        );
      })}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <GlassCard>
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center', padding: 24 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>{title}</h3>
        <p className="muted" style={{ margin: 0, maxWidth: 420 }}>
          {description}
        </p>
        {action}
      </div>
    </GlassCard>
  );
}

export function Skeleton({ height = 20 }: { height?: number }) {
  return <div className="skeleton" style={{ height }} aria-hidden="true" />;
}
