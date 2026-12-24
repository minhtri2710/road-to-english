import { fsrs, generatorParameters, type Card } from "ts-fsrs";
import { afterEach, expect, it, vi } from "vitest";

import { exportData, importData } from "./backup";
import { mergeInto } from "./backupStore";
import { isMastered, onRecallChange, queueMissed, recordRecall } from "./recall";
import { setSyncTrigger } from "./syncEvents";
import { createCard, deleteCard, Rating, reviewCard, sentenceCard, State } from "./vocab";
import { getAllCards, putCard, saveReview } from "./vocabStore";

afterEach(() => vi.unstubAllEnvs());

const input = sentenceCard("lesson", { id: "one", text: "Hi!", vi: "Chào!" });
const now = new Date("2026-01-01T00:00:00Z");
const card = createCard(input, now);

it("queues a New card once and only notifies on changes", async () => {
  const sync = vi.fn();
  const reload = vi.fn();
  setSyncTrigger(sync);
  const unsubscribe = onRecallChange(reload);
  try {
    await Promise.all([queueMissed(input, now), queueMissed(input, now)]);
    expect(await getAllCards()).toEqual([card]);
    await recordRecall(input, false, now);
    await queueMissed(input, now);
    expect(await getAllCards()).toEqual([reviewCard(card, Rating.Again, now)]);
    expect(sync).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledTimes(2);
  } finally {
    unsubscribe();
    setSyncTrigger(undefined);
  }
});

it("creates and rates Good, preserving concurrent history despite clock rollback", async () => {
  await Promise.all([recordRecall(input, true, now), recordRecall(input, true, now)]);
  const first = reviewCard(card, Rating.Good, now);
  const second = reviewCard(first, Rating.Good, now);
  expect(await getAllCards()).toEqual([second]);
  const earlier = new Date(0);
  await recordRecall(input, false, earlier);
  expect(await getAllCards()).toEqual([reviewCard(second, Rating.Again, earlier)]);
});

it("never revives a tombstone", async () => {
  const removed = deleteCard(card, now);
  await putCard(removed);
  await recordRecall(input, true, now);
  await queueMissed(input, now);
  expect(await getAllCards()).toEqual([removed]);
});

it("requires a live Review card with a later-day recall", () => {
  const today = reviewCard(card, Rating.Easy, now);
  expect(today.fsrs.state).toBe(State.Review);
  expect(isMastered(today)).toBe(false);
  const later = reviewCard(today, Rating.Good, today.fsrs.due);
  expect(isMastered(later)).toBe(true);
  expect(isMastered(deleteCard(later, later.fsrs.due))).toBe(false);
  expect(isMastered(reviewCard(later, Rating.Again, later.fsrs.due))).toBe(false);
});

it.each(["lesson", "deck"])("tracks later local days through %s ratings, independently of scheduling", async (path) => {
  vi.stubEnv("TZ", "Asia/Ho_Chi_Minh");
  const start = new Date("2026-01-01T23:40Z");
  expect(start.getHours()).toBe(6);
  const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));
  let plain: Card = createCard(input, start).fsrs;
  if (path === "deck") await putCard(createCard(input, start));
  const rate = async (time: string, rating: typeof Rating.Good | typeof Rating.Again, mastered: boolean) => {
    const date = new Date(time);
    if (path === "lesson") {
      await recordRecall(input, rating === Rating.Good, date);
    } else {
      expect(await saveReview((await getAllCards())[0]!, rating, date)).toBe(true);
    }
    const stored = (await getAllCards())[0]!;
    plain = scheduler.next(plain, new Date(stored.updatedAt), rating).card;
    expect(stored.fsrs).toEqual({ ...plain, elapsed_days: stored.fsrs.elapsed_days });
    expect(isMastered(stored)).toBe(mastered);
  };
  await rate("2026-01-01T23:40Z", Rating.Good, false);
  await rate("2026-01-01T23:51Z", Rating.Good, false);
  await rate("2026-01-02T00:05Z", Rating.Good, false);
  await rate("2026-01-02T17:01Z", Rating.Good, true);
  await rate("2026-01-02T18:01Z", Rating.Good, true);
  await rate("2026-01-01T00:01Z", Rating.Good, true);
  const state = { cards: await getAllCards(), practiceDays: [], lessonCompletion: [], learnProgress: [], userLessons: [] };
  const restored = importData(exportData(state, now));
  expect(restored.cards[0]!.fsrs.elapsed_days).toBe(1);
  await putCard(card);
  await mergeInto({ ...restored, syncEpoch: "epoch" }, { cards: [], learnProgress: [] });
  expect(await getAllCards()).toEqual(state.cards);
  await rate("2026-01-03T00:05Z", Rating.Again, false);
});

it("counts a later-day lesson recall graduating from Good but not from Again", async () => {
  const tomorrow = new Date("2026-01-02T00:00:00Z");
  await recordRecall(input, true, now);
  await recordRecall(input, true, tomorrow);
  expect(isMastered((await getAllCards())[0]!)).toBe(true);
  await putCard(reviewCard(card, Rating.Again, now));
  await recordRecall(input, true, tomorrow);
  expect(isMastered((await getAllCards())[0]!)).toBe(false);
});
