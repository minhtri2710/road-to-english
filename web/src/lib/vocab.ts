import {
  createEmptyCard,
  fsrs,
  generatorParameters,
} from "ts-fsrs";
import { Rating, State } from "ts-fsrs";
import type { Card, Grade } from "ts-fsrs";

import { tr } from "../i18n";
import { cardWord, isCardWord } from "./words";

export { Rating, State } from "ts-fsrs";
export type { Grade } from "ts-fsrs";

export interface CardSource {
  lessonId: string;
  sentenceId: string;
  // "" for a sentence card; one cardWord() for a word card (see isCardWord).
  word: string;
}

// The stored, synced and exported schedule. ts-fsrs 6 dropped elapsed_days; the app keeps it (see reviewCard).
export type CardSchedule = Card & { elapsed_days: number };

export interface VocabCard {
  id: string;
  front: string;
  back: string;
  source: CardSource;
  fsrs: CardSchedule;
  // ISO 8601 UTC time of the last create, review, delete, undo or re-save; the sync merge key.
  updatedAt: string;
  // Set on a tombstone: the card stays stored so the delete syncs, but is out of the deck.
  deletedAt: string | null;
}

export type NewCard = Omit<VocabCard, "id" | "fsrs" | "updatedAt" | "deletedAt">;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Text the api accepts: any string without U+0000.
export function isText(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\u0000");
}

export function cardId({ lessonId, sentenceId, word }: CardSource): string {
  return word === "" ? `${lessonId}:${sentenceId}` : `${lessonId}:${sentenceId}:${word}`;
}

export const CARD_BACK_SEPARATOR = " — ";

// A sentence card: the sentence text on the front; on the back its Vietnamese, when the lesson has
// it, then its notes.
export function sentenceCard(
  lessonId: string,
  sentence: { id: string; text: string; vi: string; notes?: string },
): NewCard {
  return {
    front: sentence.text,
    back: [sentence.vi, sentence.notes].filter(Boolean).join(CARD_BACK_SEPARATOR),
    source: { lessonId, sentenceId: sentence.id, word: "" },
  };
}

// A word card's back: its sentence, then the Vietnamese when the lesson has it.
export function wordCardBack(sentence: string, vi: string): string {
  return vi ? `${sentence}${CARD_BACK_SEPARATOR}${vi}` : sentence;
}

// A word card: the word as the sentence writes it on the front, its sentence card's context on the back.
export function wordCard(lessonId: string, sentence: { id: string; text: string; vi: string }, word: string): NewCard {
  return {
    front: word,
    back: wordCardBack(sentence.text, sentence.vi),
    source: { lessonId, sentenceId: sentence.id, word: cardWord(word) },
  };
}

// A card back split around its Vietnamese, or null when it has none. Only library lessons have
// Vietnamese, never empty and never holding the separator: user lessons keep vi empty. So a word
// card's Vietnamese follows its last separator, and a sentence card's runs to its first, or is the
// whole back without notes.
export function splitCardBack(card: VocabCard): { before: string; vi: string; after: string } | null {
  if (card.source.lessonId.startsWith("user-")) {
    return null;
  }
  if (card.source.word === "") {
    const end = card.back.indexOf(CARD_BACK_SEPARATOR);
    const vi = end === -1 ? card.back : card.back.slice(0, end);
    // Early library backs held English notes alone. Every current translation has a marked letter.
    if (!/[àáâãèéêìíòóôõùúýăđĩũơưạ-ỹ]/iu.test(vi.normalize("NFC"))) return null;
    return { before: "", vi, after: card.back.slice(vi.length) };
  }
  const start = card.back.lastIndexOf(CARD_BACK_SEPARATOR);
  if (start === -1) {
    return null;
  }
  const viStart = start + CARD_BACK_SEPARATOR.length;
  return { before: card.back.slice(0, viStart), vi: card.back.slice(viStart), after: "" };
}

// The api MaxKeyBytes: the longest card id, in UTF-8 bytes, that sync accepts.
export const MAX_KEY_BYTES = 1024;

export function isKeySize(value: string): boolean {
  return new TextEncoder().encode(value).length <= MAX_KEY_BYTES;
}

const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));

export function createCard(input: NewCard, now: Date): VocabCard {
  if (input.source.word !== "" && !isCardWord(input.source.word)) {
    throw new Error(`Invalid card word: ${input.source.word}`);
  }
  const id = cardId(input.source);
  if (!isKeySize(id)) {
    throw new Error("Card id too long");
  }
  return {
    id,
    ...input,
    fsrs: { ...createEmptyCard(now), elapsed_days: 0 },
    updatedAt: now.toISOString(),
    deletedAt: null,
  };
}

// Rates at max(now, updatedAt + 1 ms, last_review): a clock behind another device's review would
// make ts-fsrs throw, and a tie with the stored updatedAt would lose the merge. Stored times never
// go backwards.
function reviewTime(card: VocabCard, now: Date): Date {
  return new Date(Math.max(now.getTime(), Date.parse(card.updatedAt) + 1, card.fsrs.last_review?.getTime() ?? 0));
}

function localDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

export function reviewCard(card: VocabCard, rating: Grade, now: Date, lessonRecall = false): VocabCard {
  const at = reviewTime(card, now);
  const previous = card.fsrs;
  const next: CardSchedule = { ...scheduler.next(previous, at, rating).card, elapsed_days: 0 };
  if (card.source.word === "") {
    // ts-fsrs computes intervals from last_review. elapsed_days is the app's own: a sentence card's local days
    // since a previous success, retained on same-day successes and reset on Again. Only a lesson
    // recall can demonstrate production while graduating from Learning (step 1 follows Good).
    const review = previous.state === State.Review;
    const learned = lessonRecall && previous.state === State.Learning && previous.learning_steps === 1;
    if (next.state === State.Review && previous.last_review && (review || learned)) {
      const days = localDay(now) - localDay(previous.last_review);
      next.elapsed_days = days > 0 ? days : review ? previous.elapsed_days : 0;
    }
  }
  return { ...card, fsrs: next, updatedAt: at.toISOString() };
}

export const GRADES: readonly Grade[] = [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy];

// The due each grade would give if rated now: the reviewCard schedule, without the review.
export function previewIntervals(card: VocabCard, now: Date): Record<Grade, Date> {
  const preview = scheduler.repeat(card.fsrs, reviewTime(card, now));
  return Object.fromEntries(GRADES.map((grade) => [grade, preview[grade].card.due])) as Record<Grade, Date>;
}

const MINUTE = 60_000;

// A duration as short text: "<1 min", "N min", "N h", "N d", "N mo", "N y"; mo and y keep one decimal under 10.
export function formatInterval(ms: number): string {
  if (ms < MINUTE) {
    return tr("<1 min");
  }
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 60) {
    return tr("{n} min", { n: minutes });
  }
  const hours = Math.round(ms / (60 * MINUTE));
  if (hours < 24) {
    return tr("{n} h", { n: hours });
  }
  const days = Math.round(ms / (24 * 60 * MINUTE));
  if (days < 30) {
    return tr("{n} d", { n: days });
  }
  // Months that round to 12 read as a year, so "12 mo" never shows.
  const months = days / 30;
  const [value, unit] = Math.round(months) < 12 ? [months, "mo"] : [Math.max(1, days / 365), "y"];
  const n = value < 10 ? Number(value.toFixed(1)) : Math.round(value);
  return unit === "mo" ? tr("{n} mo", { n }) : tr("{n} y", { n });
}

// An edit's timestamp: later than the stored copy even when this device's clock is behind it, so the edit wins the merge.
export function editStamp(now: Date, storedUpdatedAt: string): string {
  return new Date(Math.max(now.getTime(), Date.parse(storedUpdatedAt) + 1)).toISOString();
}

export function deleteCard(card: VocabCard, now: Date): VocabCard {
  const at = editStamp(now, card.updatedAt);
  return { ...card, updatedAt: at, deletedAt: at };
}

// Undo: the exact previous card, FSRS state included, live again.
export function restoreCard(card: VocabCard, now: Date): VocabCard {
  return { ...card, updatedAt: editStamp(now, card.updatedAt), deletedAt: null };
}

export const NEW_CARDS_PER_DAY = 20;

// Keeps every non-New due card and at most `NEW_CARDS_PER_DAY - introducedToday` New cards, in due order.
export function capNewCards(due: VocabCard[], introducedToday: number): VocabCard[] {
  let newLeft = Math.max(0, NEW_CARDS_PER_DAY - introducedToday);
  return due.filter((card) => {
    if (card.fsrs.state !== State.New) {
      return true;
    }
    if (newLeft === 0) {
      return false;
    }
    newLeft -= 1;
    return true;
  });
}
