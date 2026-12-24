import { withDb } from "./db";
import { notifyLocalMutation } from "./syncEvents";
import { cardId, createCard, Rating, reviewCard, State, type NewCard, type VocabCard } from "./vocab";

const listeners = new Set<() => void>();

export function onRecallChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

async function save(card: NewCard, now: Date, rating?: typeof Rating.Good | typeof Rating.Again): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction("cards", "readwrite");
    const stored = await tx.store.get(cardId(card.source));
    if (stored && (stored.deletedAt !== null || rating === undefined)) {
      await tx.done;
      return;
    }
    const current = stored ?? createCard(card, now);
    const next = rating === undefined ? current : reviewCard(current, rating, now, true);
    await tx.store.put({ ...next, dirty: true });
    await tx.done;
    notifyLocalMutation();
    for (const listener of listeners) {
      listener();
    }
  });
}

export function recordRecall(card: NewCard, recalled: boolean, now: Date): Promise<void> {
  return save(card, now, recalled ? Rating.Good : Rating.Again);
}

export function queueMissed(card: NewCard, now: Date): Promise<void> {
  return save(card, now);
}

export function isMastered(card: VocabCard): boolean {
  return card.deletedAt === null && card.fsrs.state === State.Review && card.fsrs.reps >= 2 && card.fsrs.elapsed_days >= 1;
}
