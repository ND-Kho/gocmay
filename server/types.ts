export interface Sql { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{rows: T[]}>; }
export type Identity = { id: string };
export type VerifyToken = (token: string) => Promise<Identity | null>;
export type Profile = { id: string; display_name: string; role: 'customer'|'admin'; status: 'active'|'blocked' };
