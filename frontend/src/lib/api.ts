// The shapes backend/api.py sends, and the one function that talks to it.
declare global {
  interface Window {
    API_BASE?: string;
  }
}

export type Change = string; // "quick" | "luggage" | "elders", or the passenger's own minutes as digits
export type State = "On track" | "Tight" | "At risk" | "Disrupted" | "Lost contact" | "Departed";
export type ReplayKind = "missed" | "smooth" | "gap";

export interface Odds {
  pair: string;
  asOf: string;
  estimate: { stop: string; gap: number } | null;
  first: { train: string; arrive: number; from: string | null };
  second: { train: string; depart: number; to: string };
  hub: string;
  hubs: { code: string; name: string }[];
  hubName: string;
  wait: number;
  nights: number;
  arrivals: number[];
  past: [date: string, arrived: number][];
  /** Winters the station itself did not record, estimated from the stop before it. Not part of the odds. */
  earlier?: { stop: string; run: number; right: number; checked: number; nights: [date: string, arrived: number][] } | null;
  safe: Record<Change, number>;
  changes: Record<Change, number[]>;
  chances: Record<Change, { value: number; text: string }>;
  replays: { night: ReplayKind; date: string }[];
  live: string | null;
}

export interface Trip {
  tripId: string;
  mode: "live" | "replay";
  night: string;
  change: Change;
  changeMinutes: number[];
  first: string;
  second: string;
  hub: string;
  platforms: (string | null)[];
  route: { stop: string; name: string; due: number; arrived: number | null }[];
  alerts: { at: number; emailed: boolean }[];
  state: State;
  now: number;
  checkedAt?: number | null;
  chance: number | null;
  chanceText?: string | null;
  reason: string;
  last: { stop: string; name: string; arrived: number; late: number } | null;
  departure: number;
  decideBy: number | null;
  backups: { train: string; depart: number }[];
  arrivals?: number[] | null;
  spread?: number[] | null;
}

export class ApiError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export function apiBase(): string {
  return ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) ? "" : window.API_BASE ?? "";
}

export async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(apiBase() + path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection.");
  }
  const data = await reply.json().catch(() => ({}));
  if (!reply.ok) throw new ApiError(data.error || data.message || "Something went wrong. Try again.", reply.status);
  return data as T;
}
