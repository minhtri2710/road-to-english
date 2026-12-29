import { withDb, type StoredLearnProgress } from "./db";
import { notifyLocalMutation } from "./syncEvents";

// "on" while the learner keeps Learn mode on in the guided view; every lesson opens in it. A device preference: not synced.
export const LEARN_MODE_KEY = "road-to-english.learnMode";

// A lesson's Shadow Gate progress: the sentences passed or skipped, and the skips used. Synced and backed up
// per lesson, where copies from two devices add up (mergeLearn) and a Start over carries to other devices too.
export interface LearnProgress {
  passed: string[];
  skipsUsed: number;
}

const EMPTY_LEARN_PROGRESS: LearnProgress = { passed: [], skipsUsed: 0 };

export const SKIPS_PER_LESSON = 3;

export async function readLearnProgress(lessonId: string): Promise<LearnProgress> {
  const stored = await withDb((db) => db.get("learnProgress", lessonId));
  if (!stored) return EMPTY_LEARN_PROGRESS;
  return { passed: stored.passed, skipsUsed: stored.skipsUsed };
}

export type LearnChange =
  | { kind: "pass" | "skip"; sentenceId: string }
  | { kind: "reset" };

// The next committed timestamp: after the stored copy even when the clock went backwards. StoredLearnProgress
// rows at the same instant are ordered by the write that produced them.
export function learnStamp(now: Date, existingUpdatedAt?: string): string {
  const stamp = new Date(Math.max(now.getTime(), existingUpdatedAt ? Date.parse(existingUpdatedAt) + 1 : -Infinity));
  if (stamp.getUTCFullYear() > 9999) {
    throw new Error("Learn progress timestamp out of range.");
  }
  return stamp.toISOString();
}

// Applies one committed change to the stored row in a single transaction, and asks for a sync only after the
// write commits. A change already in the stored row is a no-op: nothing is stamped or synced. Both the request
// and the transaction are awaited, so a failed put can never reject unobserved.
export async function applyLearnChange(
  lessonId: string,
  change: LearnChange,
  now = new Date(),
): Promise<LearnProgress> {
  return withDb(async (db) => {
    const tx = db.transaction("learnProgress", "readwrite");
    const changeRow = async () => {
      const existing = await tx.objectStore("learnProgress").get(lessonId);
      const current = existing ? canonicalLearn(existing) : { ...EMPTY_LEARN_PROGRESS, passedAt: [], resetAt: null };
      if (
        change.kind !== "reset" &&
        (current.passed.includes(change.sentenceId) ||
          (change.kind === "skip" && current.skipsUsed >= SKIPS_PER_LESSON))
      ) {
        return { progress: { passed: current.passed, skipsUsed: current.skipsUsed }, changed: false };
      }
      const updatedAt = learnStamp(now, existing?.updatedAt);
      const next =
        change.kind === "reset"
          ? EMPTY_LEARN_PROGRESS
          : {
              passed: [...current.passed, change.sentenceId],
              skipsUsed: current.skipsUsed + (change.kind === "skip" ? 1 : 0),
            };
      await tx.objectStore("learnProgress").put({
        lessonId,
        ...next,
        ...(change.kind === "reset"
          ? { passedAt: [], resetAt: updatedAt }
          : { passedAt: [...current.passedAt, updatedAt], resetAt: current.resetAt }),
        updatedAt,
      });
      return { progress: next, changed: true };
    };
    const [{ progress, changed }] = await Promise.all([changeRow(), tx.done]);
    if (changed) notifyLocalMutation();
    return progress;
  });
}

type DatedLearnProgress = Required<StoredLearnProgress>;

const time = (value: string | null) => (value === null ? -Infinity : Date.parse(value));

// A row in one form: times as toISOString writes them, sentences by the time they passed. A row without passedAt comes from an
// app that predates it: its sentences passed at updatedAt, and an empty one is a Start over, the only change that stored one.
export function canonicalLearn(row: StoredLearnProgress): DatedLearnProgress {
  const { lessonId, passed, passedAt, skipsUsed } = row;
  const iso = (value: string) => new Date(value).toISOString();
  const updatedAt = iso(row.updatedAt);
  const resetAt = row.resetAt ? iso(row.resetAt) : !passedAt && passed.length === 0 ? updatedAt : null;
  const dated = passed
    .map((id, i) => ({ id, at: passedAt ? iso(passedAt[i]!) : updatedAt }))
    .sort((a, b) => time(a.at) - time(b.at) || (a.id < b.id ? -1 : 1));
  return { lessonId, passed: dated.map(({ id }) => id), passedAt: dated.map(({ at }) => at), skipsUsed, resetAt, updatedAt };
}

// Merges two copies of a lesson's progress, the rule the api learn_progress upsert implements: a sentence passed on either device
// after the latest Start over stays passed, and the skips are the most used on one device since that Start over. The result does not
// depend on the order devices sync in, and merging a copy again changes nothing.
// ponytail: times are device wall clocks, as for cards, so clock skew can put a pass on the wrong side of a Start over.
export function mergeLearn(a: StoredLearnProgress, b: StoredLearnProgress): DatedLearnProgress {
  const [left, right] = [canonicalLearn(a), canonicalLearn(b)];
  const [older, newer] = time(left.resetAt) <= time(right.resetAt) ? [left, right] : [right, left];
  const passedAt = new Map<string, string>();
  for (const row of [left, right]) {
    row.passed.forEach((id, i) => {
      const at = row.passedAt[i]!;
      if (time(at) > time(newer.resetAt) && time(at) > time(passedAt.get(id) ?? null)) passedAt.set(id, at);
    });
  }
  return canonicalLearn({
    lessonId: left.lessonId,
    passed: [...passedAt.keys()],
    passedAt: [...passedAt.values()],
    skipsUsed: older.resetAt === newer.resetAt ? Math.max(older.skipsUsed, newer.skipsUsed) : newer.skipsUsed,
    resetAt: newer.resetAt,
    updatedAt: time(left.updatedAt) >= time(right.updatedAt) ? left.updatedAt : right.updatedAt,
  });
}

// Lets an open lesson reread its progress after a sync or a backup import changed it.
const changes = new EventTarget();

export function notifyLearnProgressChanged(): void {
  changes.dispatchEvent(new Event("change"));
}

export function onLearnProgressChanged(listener: () => void): () => void {
  changes.addEventListener("change", listener);
  return () => changes.removeEventListener("change", listener);
}
