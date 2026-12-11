import type { TravelMode } from '../features/travel';
import { ProviderId } from './integrations';

export interface StoredKey {
  /** Empty when the key was removed, so the removal syncs too */
  value: string;
  /** When it last changed (ms); the newest change wins */
  at: number;
}

export interface UsageEntry {
  period: string;
  count: number;
  limitReached?: boolean;
}

export type KeyMap = Partial<Record<ProviderId, StoredKey>>;
export type UsageMap = Partial<Record<ProviderId, UsageEntry>>;

/** How a day's map joins its pins: the day's way of travelling, and legs picked on their own */
export interface DayRoutes {
  mode: TravelMode;
  /** Event id of the stop a leg ends at → how to get there */
  legs: Record<string, TravelMode>;
  /** When it last changed (ms); the newest change wins */
  at: number;
}

/** Day (YYYY-MM-DD) → its route choices */
export type RouteChoices = Record<string, DayRoutes>;

/** The file kept in the user's Google Drive app folder */
export interface SyncFile {
  keys: KeyMap;
  /** Device id → that device's usage; each device only ever writes its own entry */
  usage: Record<string, UsageMap>;
  /** Missing in files from before routes were synced */
  routes?: RouteChoices;
}

/** Newest key per provider and newest choice per day win; this device's usage replaces its old copy, other devices' usage is kept */
export function mergeSync(local: SyncFile, remote: SyncFile | null, deviceId: string): SyncFile {
  const keys: KeyMap = { ...remote?.keys };
  for (const [id, key] of Object.entries(local.keys) as [ProviderId, StoredKey][]) {
    const other = keys[id];
    if (other == null || key.at >= other.at) keys[id] = key;
  }
  const routes: RouteChoices = { ...remote?.routes };
  for (const [day, choice] of Object.entries(local.routes ?? {})) {
    if (routes[day] == null || choice.at >= routes[day].at) routes[day] = choice;
  }
  return {
    keys,
    usage: { ...remote?.usage, [deviceId]: local.usage[deviceId] ?? {} },
    routes,
  };
}
