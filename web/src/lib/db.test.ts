import { openDB } from "idb";
import { createEmptyCard } from "ts-fsrs";
import { describe, expect, it } from "vitest";

import { exportData, importData } from "./backup";
import { exportBackupData } from "./backupStore";
import { openAppDatabase } from "./db";
import { readProgressSnapshot, recordPractice } from "./progressStore";
import { cardId } from "./vocab";
import { getAllCards } from "./vocabStore";

const STORES = ["cards", "dailyCounts", "learnProgress", "lessonCompletion", "meta", "practiceDays", "userLessons"];

// Version 1 was redefined in place, so early browsers hold a database without the stores added to it later.
async function createOldDatabase(version: number, stores: Record<string, string>) {
  const db = await openDB("road-to-english", version, {
    upgrade(old) {
      for (const [name, keyPath] of Object.entries(stores)) old.createObjectStore(name, { keyPath });
    },
  });
  await db.put("practiceDays", { date: "2026-01-04" });
  db.close();
}

const EARLY = { cards: "id", practiceDays: "date", lessonCompletion: "lessonId" };

describe("app database upgrade", () => {
  it.each([
    ["an early version 1", 1, EARLY],
    ["an early version 1 already moved to version 2", 2, { ...EARLY, meta: "key", learnProgress: "lessonId" }],
  ])("adds the missing stores to %s and keeps its data", async (_, version, stores) => {
    await createOldDatabase(version, stores);

    await recordPractice("2026-01-05", { newCard: false });

    const snapshot = await readProgressSnapshot("2026-01-05");
    expect(snapshot.practiceDays).toEqual(["2026-01-04", "2026-01-05"]);
    expect(snapshot.dailyCount?.actions).toBe(1);
    const db = await openAppDatabase();
    expect([...db.objectStoreNames]).toEqual(STORES);
    db.close();
  });

  it("rewrites early cards so they stay in the deck and back up", async () => {
    await createOldDatabase(1, EARLY);
    const early = (id: string, reps: number) => ({
      id,
      front: "Hello",
      back: "Xin chào",
      source: { lessonId: "lesson-1", sentenceId: "s1" },
      fsrs: { ...createEmptyCard(new Date("2026-01-04T00:00:00.000Z")), reps },
    });
    const old = await openDB("road-to-english");
    await old.put("cards", early("b-random", 1));
    await old.put("cards", early("a-random", 3));
    await old.put("cards", early("c-random", 2));
    old.close();

    const cards = await getAllCards();

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      id: cardId({ lessonId: "lesson-1", sentenceId: "s1", word: "" }),
      source: { word: "" },
      fsrs: { reps: 3 },
      deletedAt: null,
    });
    expect(importData(exportData(await exportBackupData(), new Date())).cards).toHaveLength(1);
  });
});
