import { expect, it, vi } from "vitest";

import { isMastered, onRecallChange, queueMissed, recordRecall } from "./recall";
import { setSyncTrigger } from "./syncEvents";
import { createCard, deleteCard, Rating, reviewCard, sentenceCard, State } from "./vocab";
import { getAllCards, putCard } from "./vocabStore";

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
