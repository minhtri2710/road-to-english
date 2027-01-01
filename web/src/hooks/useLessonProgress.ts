import { useEffect, useRef, useState } from "react";

import type { Lesson } from "../api/lessons";
import { todayKey, type PracticeMode } from "../lib/progress";
import { queueMissed, recordRecall } from "../lib/recall";
import { hasWordsToSay } from "../lib/shadowScore";
import { sentenceCard, wordCard, type NewCard } from "../lib/vocab";
import { cardWord, isCardWord } from "../lib/words";

type Sentence = Lesson["sentences"][number];

// Practice, missed words and sentences, and the completion save for one lesson visit.
export function useLessonProgress(
  data: Lesson,
  completed: boolean,
  recordPractice: (options: { newCard: boolean }) => Promise<void>,
  markLessonComplete: (lessonId: string) => Promise<void>,
) {
  // Each sentence and mode counts once per day of a lesson visit; other retries are not counted. The free answer
  // belongs to the lesson, under an empty sentence id.
  const practiced = useRef(new Set<string>());
  const counted = useRef(new Set<string>());
  const [, setPracticedCount] = useState(0);
  const hasPracticed = (sentenceId: string, mode: PracticeMode) => practiced.current.has(`${sentenceId}:${mode}`);
  const count = (key: string) => {
    const today = `${todayKey(new Date())} ${key}`;
    if (counted.current.has(today)) {
      return;
    }
    counted.current.add(today);
    practiced.current.add(key);
    setPracticedCount(practiced.current.size);
    void recordPractice({ newCard: false });
  };
  // A line without words ("♪♪") has nothing to answer, so no step and no completion waits for it.
  const practisable = data.sentences.filter((sentence) => hasWordsToSay(sentence.text));
  const everySentence = (...modes: PracticeMode[]) =>
    practisable.length > 0 && practisable.every((sentence) => modes.some((mode) => hasPracticed(sentence.id, mode)));
  // Sentences attempted in any mode this visit; attempting every one with words completes the lesson.
  const [attempted, setAttempted] = useState<ReadonlySet<string>>(new Set());
  const allAttempted = practisable.length > 0 && practisable.every((sentence) => attempted.has(sentence.id));
  const practice = (sentenceId: string, mode: PracticeMode) => {
    setAttempted((current) => (current.has(sentenceId) ? current : new Set(current).add(sentenceId)));
    count(`${sentenceId}:${mode}`);
  };
  const practiceFree = () => count(":free");
  // Sentences missed this visit in dictation, blank or recall: each goes to review.
  const [missedSentences, setMissedSentences] = useState<ReadonlySet<string>>(new Set());
  const [reviewSaveFailed, setReviewSaveFailed] = useState(false);
  // Sentences whose queueMissed is in flight or saved; a failed one leaves, so its next miss retries.
  const queued = useRef(new Set<string>());
  const toReview = (sentence: Sentence, save: Promise<void>) => {
    setMissedSentences((current) => (current.has(sentence.id) ? current : new Set(current).add(sentence.id)));
    return save.then(
      () => {
        setReviewSaveFailed(false);
        return true;
      },
      () => {
        setReviewSaveFailed(true);
        return false;
      },
    );
  };
  // Card words missed in a typed answer this visit, in first-occurrence order, each under the sentence
  // where it was first missed.
  const [missed, setMissed] = useState<readonly NewCard[]>([]);
  const miss = (sentence: Sentence, words: string[]) => {
    if (words.length > 0 && !queued.current.has(sentence.id)) {
      queued.current.add(sentence.id);
      void toReview(sentence, queueMissed(sentenceCard(data.id, sentence), new Date())).then((saved) => {
        if (!saved) queued.current.delete(sentence.id);
      });
    }
    setMissed((current) => {
      const next = [...current];
      for (const word of words) {
        const key = cardWord(word);
        if (isCardWord(key) && !next.some((card) => card.source.word === key)) {
          next.push(wordCard(data.id, sentence, word));
        }
      }
      return next.length === current.length ? current : next;
    });
  };
  // One recall attempt round: rates the sentence's card Good or Again, creating it when absent.
  const recall = (sentence: Sentence, recalled: boolean) => {
    practice(sentence.id, "recall");
    const save = recordRecall(sentenceCard(data.id, sentence), recalled, new Date());
    if (recalled) {
      save.catch(() => setReviewSaveFailed(true));
    } else {
      void toReview(sentence, save);
    }
  };

  // The save runs once per visit; a failure waits for Try again, and a lesson already complete is never saved again.
  const saveStarted = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const saveCompletion = () =>
    markLessonComplete(data.id).then(
      () => {
        setSaveFailed(false);
        return true;
      },
      () => {
        setSaveFailed(true);
        return false;
      },
    );
  useEffect(() => {
    if (allAttempted && !completed && !saveStarted.current) {
      saveStarted.current = true;
      void saveCompletion();
    }
  }, [allAttempted, completed]);

  return {
    practisable,
    everySentence,
    hasPracticed,
    allAttempted,
    practice,
    practiceFree,
    missed,
    miss,
    missedSentences,
    recall,
    reviewSaveFailed,
    saveFailed,
    saveCompletion,
  };
}
