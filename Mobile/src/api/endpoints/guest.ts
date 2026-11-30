import { api } from '../client';

/** Public catalogue (Server/src/routes/units.js). Week 1 only needs the list; Week 2 adds detail, quote and booking. */
export interface UnitListParams {
  q?: string;
  destination?: string;
  checkin?: string;
  checkout?: string;
  guests?: number;
  page?: number;
  limit?: number;
}

export interface UnitSummary {
  id: string;
  slug: string;
  title?: string | null;
  [key: string]: unknown;
}

export async function listUnits(params: UnitListParams = {}): Promise<{ items: UnitSummary[]; total: number }> {
  const { data } = await api.get('/units', { params });
  return data;
}
