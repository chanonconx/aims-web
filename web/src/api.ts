import type { RowResult, ImportResult } from '../../server/services/import.ts';
import type { Cml, Line, Reading, TestPoint } from '../../server/services/inspection.ts';

export type { Cml, ImportResult, Line, Reading, RowResult, TestPoint };
export interface User { username: string; display_name: string; role: 'editor' | 'viewer'; ai: boolean }
export interface HistoryEntry {
  id: number; at: string; username: string; source: 'web' | 'import'; action: 'create' | 'update' | 'delete';
  entity: string; label: string; line_number: string; changes: Record<string, [unknown, unknown]>;
}
export interface HistoryPageData { items: HistoryEntry[]; total: number; page: number; size: number; users: string[] }
export interface ChatMessage {
  id: number; role: 'user' | 'assistant'; content: string;
  meta: {
    file?: string; mode?: 'ai' | 'basic';
    sources?: { type: 'database' | 'document'; label: string; line_id?: number }[];
    import?: { id: number; filename: string; state: 'previewed' | 'confirmed' | 'applied' | 'cancelled'; result: ImportResult };
  };
}
export interface Doc { id: number; filename: string; pages: number }

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined && !form ? { 'content-type': 'application/json' } : undefined,
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.');
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'));
    throw new ApiError(res.status, data?.error ?? 'Something went wrong. Try again.');
  }
  return data as T;
}
