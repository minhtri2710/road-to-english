import type { VocabCard } from "./vocab";

// ponytail: LWW on device wall-clock updatedAt, so clock skew between devices can pick the wrong write; upgrade = server-assigned per-card version.
// The rule the api syncCard upsert implements. The newer updatedAt wins, and at equal time a tombstone beats a live card (a both-live or
// both-tombstone tie keeps `stored`). The winner is kept whole, except its fsrs, which comes from the copy with more reviews (reps only ever
// grows), or with the later last review when both have as many, so a device that knows less history never wipes it. Both choices
// ignore how the copies met, so, exact ties aside, devices end in one state whatever order they sync in.
// ponytail: reviews made apart on two devices don't add up, and the shorter history's are dropped; upgrade = sync a review log.
export function mergeCard(stored: VocabCard, incoming: VocabCard): VocabCard {
  const storedTime = Date.parse(stored.updatedAt);
  const incomingTime = Date.parse(incoming.updatedAt);
  const incomingWins =
    incomingTime > storedTime ||
    (incomingTime === storedTime && incoming.deletedAt !== null && stored.deletedAt === null);
  const [winner, loser] = incomingWins ? [incoming, stored] : [stored, incoming];
  return hasMoreHistory(loser, winner) ? { ...winner, fsrs: loser.fsrs } : winner;
}

function hasMoreHistory(card: VocabCard, other: VocabCard): boolean {
  const reps = card.fsrs.reps - other.fsrs.reps;
  return reps > 0 || (reps === 0 && (card.fsrs.last_review?.getTime() ?? -Infinity) > (other.fsrs.last_review?.getTime() ?? -Infinity));
}
