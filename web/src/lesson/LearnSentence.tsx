import { useEffect, useRef, useState } from "react";

import { VStack } from "@astryxdesign/core/VStack";

import type { Lesson } from "../api/lessons";
import type { StopMedia } from "../hooks/usePracticeMedia";
import { useT } from "../i18n";
import type { ShadowScore } from "../lib/shadowScore";
import { speak, voiceSlot } from "../lib/speech";
import type { StressDict } from "../lib/stress";
import { wordCard, type NewCard, type VocabCard } from "../lib/vocab";
import { cardWord } from "../lib/words";
import { SKIPS_PER_LESSON } from "../lib/learnProgress";
import { LearnStage } from "./LearnView";
import { ShadowGate } from "./ShadowGate";
import { SentenceWords, WordPanel } from "./WordPanel";

// One sentence in Learn mode: the stage with its caption (the video is the stage of a video lesson), a word's
// card when one is tapped, and the shadow bar that scores the sentence and unlocks the next.
export function LearnSentence({
  lesson,
  index,
  go,
  speed,
  setSpeed,
  speeds,
  passed,
  skipsLeft,
  busy,
  showVietnamese,
  stressDict,
  stopMedia,
  onChecked,
  onTyped,
  onSkip,
  savedCardIds,
  addCard,
  removeCard,
  undoRemove,
}: {
  lesson: Lesson;
  index: number;
  go: (index: number) => void;
  speed: string;
  setSpeed: (speed: string) => void;
  speeds: readonly string[];
  passed: boolean;
  skipsLeft: number;
  // True while a Learn progress save is in flight; skip and check wait for it.
  busy: boolean;
  showVietnamese: boolean;
  stressDict: StressDict | null;
  stopMedia: StopMedia;
  onChecked: (result: ShadowScore) => void;
  onTyped: () => void;
  // Resolves true only when the skip committed.
  onSkip: () => Promise<boolean>;
  savedCardIds: Set<string>;
  addCard: (input: NewCard) => Promise<void>;
  removeCard: (id: string) => Promise<VocabCard>;
  undoRemove: (tombstone: VocabCard) => Promise<boolean>;
}) {
  const t = useT();
  const sentence = lesson.sentences[index];
  const voice = voiceSlot(lesson.id, sentence.speaker);
  const count = lesson.sentences.length;
  const [selectedWord, setSelectedWord] = useState<string | null>(null);
  const panelId = `learn-word-panel-${sentence.id}`;
  // A committed skip navigates only if this sentence is still the mounted view.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const skip = async () => {
    if (await onSkip() && mounted.current) go(index + 1);
  };

  return (
    <VStack gap={2}>
      {!lesson.videoId && (
        <LearnStage
          position={t("Sentence {n} of {count}", { n: index + 1, count })}
          speeds={speeds}
          speed={speed}
          setSpeed={setSpeed}
          vi={showVietnamese ? sentence.vi : null}
          lessonId={lesson.id}
        >
          <SentenceWords
            text={sentence.text}
            panelId={panelId}
            selected={selectedWord}
            spokenChar={null}
            onSelect={setSelectedWord}
            stressDict={stressDict}
          />
        </LearnStage>
      )}
      {lesson.videoId && (
        <SentenceWords
          text={sentence.text}
          panelId={panelId}
          selected={selectedWord}
          spokenChar={null}
          onSelect={setSelectedWord}
          stressDict={stressDict}
        />
      )}
      {selectedWord && (
        <WordPanel
          key={cardWord(selectedWord)}
          id={panelId}
          text={selectedWord}
          card={wordCard(lesson.id, sentence, selectedWord)}
          savedCardIds={savedCardIds}
          addCard={addCard}
          removeCard={removeCard}
          undoRemove={undoRemove}
          hear={() => {
            stopMedia();
            speak(selectedWord, lesson.targetWpm, Number(speed), { voice });
          }}
        />
      )}
      <ShadowGate
        text={sentence.text}
        targetWpm={lesson.targetWpm}
        speed={Number(speed)}
        voice={voice}
        passed={passed}
        busy={busy}
        stopMedia={stopMedia}
        onChecked={onChecked}
        onTyped={onTyped}
        nav={{
          first: index === 0,
          last: index === count - 1,
          skipsLeft,
          skipsTotal: SKIPS_PER_LESSON,
          previous: () => go(index - 1),
          next: () => go(index + 1),
          skip: () => void skip(),
        }}
      />
    </VStack>
  );
}
