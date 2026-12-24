import { openDB } from "idb";
import { createEmptyCard } from "ts-fsrs";
import { describe, expect, it } from "vitest";

import { exportData, importData } from "./backup";
import { exportBackupData } from "./backupStore";
import { openAppDatabase } from "./db";
import { readProgressSnapshot, recordPractice } from "./progressStore";
import { cardId, createCard, deleteCard, Rating, reviewCard } from "./vocab";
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

  it("clears legacy sentence mastery once, preserving every other field and word card", async () => {
    await createOldDatabase(3, EARLY);
    const old = await openDB("road-to-english");
    const start = new Date("2026-01-01T12:00Z");
    const legacy = (word: string, dirty: boolean) => {
      const source = { lessonId: "lesson", sentenceId: "one", word };
      const fresh = createCard({ front: "hello", back: "Xin chào", source }, start);
      const learning = reviewCard(fresh, Rating.Good, start);
      const reviewed = reviewCard(learning, Rating.Good, new Date("2026-01-03T12:00Z"));
      return { ...reviewed, fsrs: { ...reviewed.fsrs, elapsed_days: 2 }, dirty };
    };
    const sentence = legacy("", false);
    const word = legacy("hello", true);
    await old.put("cards", sentence);
    await old.put("cards", word);
    old.close();

    const db = await openAppDatabase();
    expect(db.version).toBe(4);
    expect(await db.get("cards", sentence.id)).toEqual({ ...sentence, fsrs: { ...sentence.fsrs, elapsed_days: 0 } });
    expect(await db.get("cards", word.id)).toEqual(word);
    await db.put("cards", sentence);
    db.close();
    const reopened = await openAppDatabase();
    expect(await reopened.get("cards", sentence.id)).toEqual(sentence);
    reopened.close();
  });

  it("keeps a removed final id even when a random-id copy has more reviews", async () => {
    await createOldDatabase(1, EARLY);
    const old = await openDB("road-to-english");
    const now = new Date("2026-01-01T12:00Z");
    const source = { lessonId: "lesson", sentenceId: "one", word: "" };
    const card = createCard({ front: "Hello", back: "Xin chào", source }, now);
    const removed = { ...deleteCard(card, now), dirty: false };
    await old.put("cards", removed);
    await old.put("cards", { ...reviewCard(card, Rating.Good, now), id: "a-random" });
    old.close();
    const db = await openAppDatabase();
    expect(await db.getAll("cards")).toEqual([removed]);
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
