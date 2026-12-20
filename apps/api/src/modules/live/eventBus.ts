import { EventEmitter } from 'node:events';

export interface LiveEvent {
  id: number;
  sessionId: string;
  type: 'snapshot_dirty' | 'beacon_status' | 'session_state';
  at: string;
  payload: Record<string, unknown>;
}

/**
 * In-process pub/sub with bounded ring buffer for Last-Event-ID SSE resume (E7).
 * Note: For multi-instance horizontal scale, back this interface with Redis Pub/Sub.
 */
export class LiveEventBus {
  private readonly emitter = new EventEmitter();
  private readonly buffers = new Map<string, LiveEvent[]>();
  private seq = 0;
  private readonly maxBufferPerSession = 100;

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  publish(sessionId: string, type: LiveEvent['type'], payload: Record<string, unknown>): LiveEvent {
    this.seq += 1;
    const event: LiveEvent = {
      id: this.seq,
      sessionId,
      type,
      at: new Date().toISOString(),
      payload,
    };
    const buf = this.buffers.get(sessionId) ?? [];
    buf.push(event);
    if (buf.length > this.maxBufferPerSession) {
      buf.shift();
    }
    this.buffers.set(sessionId, buf);
    this.emitter.emit(sessionId, event);
    return event;
  }

  subscribe(sessionId: string, listener: (event: LiveEvent) => void): () => void {
    this.emitter.on(sessionId, listener);
    return () => {
      this.emitter.off(sessionId, listener);
    };
  }

  getSince(sessionId: string, lastEventId: number): LiveEvent[] {
    const buf = this.buffers.get(sessionId) ?? [];
    return buf.filter((e) => e.id > lastEventId);
  }

  clearSession(sessionId: string): void {
    this.buffers.delete(sessionId);
  }
}
