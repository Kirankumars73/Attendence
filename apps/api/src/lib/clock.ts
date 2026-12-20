export interface Clock {
  now(): Date;
  nowMs(): number;
}

export const systemClock: Clock = {
  now: () => new Date(),
  nowMs: () => Date.now(),
};

export function fixedClock(ms: number): Clock {
  return {
    now: () => new Date(ms),
    nowMs: () => ms,
  };
}
