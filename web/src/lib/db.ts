import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import type { Lesson } from "../api/lessons";
import { cardId, type VocabCard } from "./vocab";

// The stored card: dirty until a 200 settles exactly this version.
export type StoredCard = VocabCard & { dirty: boolean };

interface AppDatabase extends DBSchema {
  cards: { key: string; value: StoredCard };
  practiceDays: { key: string; value: { date: string } };
  lessonCompletion: { key: string; value: { lessonId: string } };
  // syncEpoch is the epoch of the server copy this device last synced with.
  meta: { key: string; value: { key: "owner"; ownerId: string } | { key: "syncEpoch"; epoch: string } };
  // Local-only: not synced, not in backup.
  dailyCounts: { key: string; value: DailyCount };
  // Not synced; carried only by the backup file.
  userLessons: { key: string; value: Lesson };  // Synced and in backup: each lesson's Learn mode progress, merged by mergeLearn.
  learnProgress: { key: string; value: StoredLearnProgress };
}

export interface StoredLearnProgress {
  lessonId: string;
  passed: string[];
  skipsUsed: number;
  updatedAt: string;
  // When each passed sentence passed, in the order of `passed`, and the last Start over. Missing in rows written before these fields.
  passedAt?: string[];
  resetAt?: string | null;
}

export interface DailyCount {
  date: string;
  actions: number;
  newCards: number;
}

type EarlyCard = Pick<StoredCard, "id" | "front" | "back" | "fsrs"> &
  Partial<Pick<StoredCard, "updatedAt" | "deletedAt" | "dirty">> & {
    source: Omit<StoredCard["source"], "word"> & { word?: string };
  };

const STORES = {
  cards: "id",
  practiceDays: "date",
  lessonCompletion: "lessonId",
  meta: "key",
  dailyCounts: "date",
  userLessons: "id",
  learnProgress: "lessonId",
} as const;

export function openAppDatabase(): Promise<IDBPDatabase<AppDatabase>> {
  return openDB<AppDatabase>("road-to-english", 4, {
    async upgrade(db, oldVersion, _newVersion, tx) {
      // ponytail: one local DB per browser profile; upgrade = key the IndexedDB name by user id.
      // Version 1 was redefined in place, so an older database can lack any store: add what is missing, keep the rest.
      for (const [name, keyPath] of Object.entries(STORES) as [keyof typeof STORES, string][]) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath });
        }
      }
      const cards = tx.objectStore("cards");
      // v3 and earlier used plain FSRS elapsed days, not production mastery. A later old
      // backup or sync can still over-report mastery because cards carry no version.
      if (oldVersion < 4) {
        for (const card of await cards.getAll()) {
          if (!card.source.word && card.fsrs.elapsed_days !== 0) {
            card.fsrs.elapsed_days = 0;
            await cards.put(card);
          }
        }
      }
      // Early cards have a random id and no word, merge fields or dirty flag; rewrite those in today's shape.
      for (const card of (await cards.getAll()) as EarlyCard[]) {
        const source = { ...card.source, word: card.source.word ?? "" };
        const id = cardId(source);
        if (card.id === id && card.updatedAt !== undefined && card.deletedAt !== undefined && card.dirty !== undefined) {
          continue;
        }
        if (card.id !== id) {
          await cards.delete(card.id);
          // The same sentence could be saved twice under random ids: the copy with more reviews stays.
          const other = await cards.get(id);
          if (other && (other.deletedAt || other.fsrs.reps >= card.fsrs.reps)) {
            continue;
          }
        }
        await cards.put({
          ...card,
          id,
          source,
          updatedAt: card.updatedAt ?? (card.fsrs.last_review ?? new Date()).toISOString(),
          deletedAt: card.deletedAt ?? null,
          dirty: true,
        });
      }
    },
  });
}

// Opens per call: tests swap indexedDB per test and the e2e storage-failure spec overrides indexedDB.open.
export async function withDb<T>(fn: (db: IDBPDatabase<AppDatabase>) => Promise<T>): Promise<T> {
  const db = await openAppDatabase();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}
