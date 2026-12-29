import { deleteCard, editStamp, restoreCard, reviewCard, type Grade, type VocabCard } from "./vocab";

import { withDb, type StoredCard } from "./db";
import { mergeCard } from "./mergeCard";
import { notifyLocalMutation } from "./syncEvents";

export async function putCard(card: VocabCard): Promise<void> {
  return withDb(async (db) => {
    await db.put("cards", { ...card, dirty: true });
    notifyLocalMutation();
  });
}

// Save: merges the new card into the stored copy in one transaction, so a re-save keeps the stored FSRS history.
// It is stamped after the stored copy, so saving a removed card again works even when this device's clock is behind.
export async function saveCard(card: VocabCard): Promise<void> {
  return withDb(async (db) => {
    const tx = db.transaction("cards", "readwrite");
    const stored = await tx.store.get(card.id);
    const next = stored
      ? mergeCard(stored, { ...card, updatedAt: editStamp(new Date(card.updatedAt), stored.updatedAt) })
      : card;
    await tx.store.put({ ...next, dirty: true });
    await tx.done;
    notifyLocalMutation();
  });
}

// A history merge replaces fsrs at the same updatedAt, so the fsrs is part of a card's version.
function sameFsrs(left: VocabCard, right: VocabCard): boolean {
  return (
    left.fsrs.reps === right.fsrs.reps &&
    left.fsrs.due.getTime() === right.fsrs.due.getTime() &&
    left.fsrs.last_review?.getTime() === right.fsrs.last_review?.getTime()
  );
}

// Compares instants, not strings: the api writes the same time as .12Z that this app writes as .120Z.
function sameInstant(left: string | null, right: string | null): boolean {
  return left === null || right === null ? left === right : Date.parse(left) === Date.parse(right);
}

// Two copies of a card are the same version.
export function sameVersion(left: VocabCard, right: VocabCard): boolean {
  return sameInstant(left.updatedAt, right.updatedAt) && sameInstant(left.deletedAt, right.deletedAt) && sameFsrs(left, right);
}

// The card the UI and the backup file see: the stored card without its sync flag.
export function plainCard(stored: StoredCard): VocabCard {
  const { dirty, ...card } = stored;
  void dirty;
  return card;
}

// Writes the next version of the stored copy only while `unchanged` holds for it, in one transaction.
async function replaceIf(id: string, unchanged: (stored: VocabCard) => boolean, next: (stored: VocabCard) => VocabCard): Promise<boolean> {
  return withDb(async (db) => {
    const tx = db.transaction("cards", "readwrite");
    const stored = await tx.store.get(id);
    const replaced = stored !== undefined && unchanged(stored);
    if (replaced) {
      await tx.store.put({ ...next(stored), dirty: true });
    }
    await tx.done;
    if (replaced) {
      notifyLocalMutation();
    }
    return replaced;
  });
}

// Remove: tombstones the stored copy, so a review saved after `card` was loaded is kept.
export async function removeStored(card: VocabCard, now: Date): Promise<VocabCard> {
  return withDb(async (db) => {
    const tx = db.transaction("cards", "readwrite");
    const stored = await tx.store.get(card.id);
    const tombstone = deleteCard(stored ? plainCard(stored) : card, now);
    await tx.store.put({ ...tombstone, dirty: true });
    await tx.done;
    notifyLocalMutation();
    return tombstone;
  });
}

// Undo: restores the card only while the stored copy is still this tombstone. A sync may have given it a longer history, which stays.
export function restoreTombstone(tombstone: VocabCard, now: Date): Promise<boolean> {
  return replaceIf(
    tombstone.id,
    (stored) => sameInstant(stored.updatedAt, tombstone.updatedAt) && sameInstant(stored.deletedAt, tombstone.deletedAt),
    (stored) => restoreCard(stored, now),
  );
}

// Rating: writes the review only while the stored copy is still the card that was rated.
export function saveReview(card: VocabCard, rating: Grade, now: Date): Promise<boolean> {
  return replaceIf(card.id, (stored) => sameVersion(stored, card), () => reviewCard(card, rating, now));
}

export async function getAllCards(): Promise<VocabCard[]> {
  return withDb(async (db) => {
    return (await db.getAll("cards")).map(plainCard);
  });
}

export function dueCards(cards: VocabCard[], now: Date): VocabCard[] {
  const nowTime = now.getTime();

  // ponytail: linear scan + JS sort; add a by-due index if decks grow large.
  return cards
    .filter((card) => card.deletedAt === null && card.fsrs.due.getTime() <= nowTime)
    .sort((left, right) => left.fsrs.due.getTime() - right.fsrs.due.getTime());
}
