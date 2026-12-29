import type { Db } from '../db/index.ts';
import type { User } from '../services/auth.ts';
import type { Batch, ImportResult } from '../services/import.ts';

export interface Source { type: 'database' | 'document'; label: string; line_id?: number }

/** What one chat turn can see, and what it collects along the way. */
export interface Turn {
  db: Db;
  user: User;
  message: string;
  batch: Batch | null;
  sources: Map<string, Source>;
  preview: ImportResult | null;
}

export function cite(turn: Turn, source: Source) {
  turn.sources.set(`${source.type}:${source.label}`, source);
}
export const isThai = (s: string) => /[\u0E00-\u0E7F]/.test(s);
