import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isMastered, onRecallChange } from "../lib/recall";
import {
  createCard,
  deleteCard,
  type Grade,
  type NewCard,
  type VocabCard,
} from "../lib/vocab";
import {
  dueCards,
  getAllCards,
  putCard,
  restoreTombstone,
  saveCard,
  saveReview,
} from "../lib/vocabStore";
import { tr } from "../i18n";

// A live card due within this window is refreshed in on time, so a card rated Again comes back in-session.
const NEXT_DUE_WINDOW_MS = 60 * 60_000;

export function useVocabDeck() {
  const [cards, setCards] = useState<VocabCard[]>([]);
  // True only until the first load settles; a later refresh keeps the current cards on screen.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [now, setNow] = useState(() => new Date());

  // Only the latest refresh installs its result, so an older overlapping one cannot land a stale snapshot.
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    try {
      const loaded = await getAllCards();
      if (current !== generation.current) {
        return;
      }
      setCards(loaded);
      setNow(new Date());
      setError(null);
    } catch (loadError) {
      if (current !== generation.current) {
        return;
      }
      setError(loadError instanceof Error ? loadError : new Error(tr("Unable to load cards")));
    } finally {
      if (current === generation.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
    return onRecallChange(refresh);
  }, [refresh]);

  // Cards that became due while the tab was hidden or unfocused show up on return.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    const onFocus = () => void refresh();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  // An app left open keeps its countdown and due cards current, and re-renders past midnight.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const due = useMemo(() => dueCards(cards, now), [cards, now]);
  // Earliest future due among live cards, when within the window.
  const nextDueTime = useMemo(() => {
    const nowTime = now.getTime();
    let next: number | null = null;
    for (const card of cards) {
      const dueTime = card.fsrs.due.getTime();
      if (card.deletedAt === null && dueTime > nowTime && dueTime - nowTime <= NEXT_DUE_WINDOW_MS && (next === null || dueTime < next)) {
        next = dueTime;
      }
    }
    return next;
  }, [cards, now]);

  // Re-arms after every refresh (`now`), so a timer that fires before the card is due tries again.
  useEffect(() => {
    if (nextDueTime === null) {
      return;
    }
    const timer = window.setTimeout(() => void refresh(), Math.max(0, nextDueTime - Date.now()));
    return () => window.clearTimeout(timer);
  }, [nextDueTime, now, refresh]);
  const masteredByLesson = useMemo(() => {
    const counts = new Map<string, number>();
    for (const card of cards) {
      const { lessonId, word } = card.source;
      if (word === "" && isMastered(card)) {
        counts.set(lessonId, (counts.get(lessonId) ?? 0) + 1);
      }
    }
    return counts;
  }, [cards]);
  const savedCardIds = useMemo(
    () => new Set(cards.filter((card) => card.deletedAt === null).map((card) => card.id)),
    [cards],
  );

  const addCard = useCallback(
    async (input: NewCard) => {
      await saveCard(createCard(input, new Date()));
      await refresh();
    },
    [refresh],
  );

  const review = useCallback(
    // Resolves false, writing nothing, when the stored card changed since `card` was loaded.
    async (card: VocabCard, rating: Grade) => {
      const saved = await saveReview(card, rating, new Date());
      await refresh();
      return saved;
    },
    [refresh],
  );

  // Returns the tombstone it wrote, for Undo.
  const removeCard = useCallback(
    async (id: string) => {
      const card = cards.find((stored) => stored.id === id && stored.deletedAt === null);
      if (!card) {
        throw new Error(`No saved card ${id}`);
      }
      const tombstone = deleteCard(card, new Date());
      await putCard(tombstone);
      await refresh();
      return tombstone;
    },
    [cards, refresh],
  );

  // Resolves false, writing nothing, when the card changed since `tombstone` was written.
  const undoRemove = useCallback(
    async (tombstone: VocabCard) => {
      const restored = await restoreTombstone(tombstone, new Date());
      await refresh();
      return restored;
    },
    [refresh],
  );

  const nextDueInMinutes = nextDueTime === null ? null : Math.ceil((nextDueTime - now.getTime()) / 60_000);

  return { cards, masteredByLesson, due, nextDueInMinutes, savedCardIds, loading, error, addCard, removeCard, undoRemove, review, reload: refresh };
}
