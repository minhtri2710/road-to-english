import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import * as stylex from "@stylexjs/stylex";

import type { Lesson } from "../api/lessons";
import { Status } from "../components/feedback";
import { IconLabel } from "../components/icons";
import { sharedStyles } from "../components/styles";
import type { StopMedia } from "../hooks/usePracticeMedia";
import { speak, speechSupported, stopSpeaking, voiceSlot } from "../lib/speech";
import { useT } from "../i18n";

const styles = stylex.create({
  lines: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--spacing-2)",
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  // Enlarged text wraps a long choice instead of pushing it off a narrow screen.
  choice: {
    maxWidth: "100%",
    height: "auto",
    minHeight: "var(--size-element-md)",
    whiteSpace: "normal",
    textAlign: "start",
  },
  choiceLabel: {
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
  speaker: {
    marginInlineEnd: "var(--spacing-2)",
    fontFamily: "var(--rte-font-mono)",
    color: "var(--color-text-secondary)",
  },
});

// Listen first: the whole lesson spoken in order with its text hidden, then the gist question, then the text.
export function LessonListen({
  lesson,
  speed,
  playing,
  setPlaying,
  heard,
  onHeard,
  revealed,
  onReveal,
  stopMedia,
}: {
  lesson: Lesson;
  speed: number;
  // Held by the lesson, so any other medium that starts ends the playback.
  playing: boolean;
  setPlaying: (playing: boolean) => void;
  // The lesson played to its end this visit.
  heard: boolean;
  onHeard: () => void;
  // The text shows: after the playback, and after the question when the lesson has one.
  revealed: boolean;
  onReveal: () => void;
  stopMedia: StopMedia;
}) {
  const t = useT();
  const [index, setIndex] = useState(0);
  // The sentence to speak next, so a speed change mid-playback carries on from it.
  const position = useRef(0);
  const [failed, setFailed] = useState(false);
  const [answer, setAnswer] = useState<number | null>(null);
  const questionId = useId();
  const canSpeak = speechSupported();
  const { question } = lesson;
  const count = lesson.sentences.length;

  useEffect(() => {
    if (!playing) {
      return;
    }
    let latest: SpeechSynthesisUtterance | null = null;
    const play = (next: number) => {
      if (next === lesson.sentences.length) {
        setPlaying(false);
        onHeard();
        if (!lesson.question) onReveal();
        return;
      }
      position.current = next;
      setIndex(next);
      const sentence = lesson.sentences[next];
      latest = speak(sentence.text, lesson.targetWpm, speed, {
        voice: voiceSlot(lesson.id, sentence.speaker),
        onEnd: () => play(next + 1),
        onError: () => {
          setPlaying(false);
          setFailed(true);
        },
      });
    };
    play(position.current);
    return () => stopSpeaking(latest);
  }, [playing, speed, lesson]);

  return (
    <VStack gap={3} xstyle={sharedStyles.sentence}>
      <Text as="p">
        {t("Listen to the whole lesson first, without reading.")}
        {question && ` ${t("Then answer one question about what you heard.")}`}
      </Text>
      <HStack gap={2} align="center" wrap="wrap">
        <Button
          label={playing ? t("Stop") : heard ? t("Play again") : t("Play the lesson")}
          children={
            <IconLabel icon={playing ? "stop" : "listen"}>
              {playing ? t("Stop") : heard ? t("Play again") : t("Play the lesson")}
            </IconLabel>
          }
          variant="primary"
          isDisabled={!canSpeak}
          onClick={() => {
            stopMedia();
            if (!playing) {
              position.current = 0;
              setFailed(false);
              setPlaying(true);
            }
          }}
        />
        {playing && <Text type="supporting">{t("Sentence {n} of {count}", { n: index + 1, count })}</Text>}
      </HStack>
      {!canSpeak && (
        <Text as="p" type="supporting">
          {t("Play disabled: speech synthesis is not supported in this browser.")}
        </Text>
      )}
      <Status>
        {failed && (
          <Text as="p" type="supporting">
            {t("Couldn't play the sentence. Check your browser's speech settings.")}
          </Text>
        )}
      </Status>
      {heard && question && (
        <VStack gap={1} role="group" aria-labelledby={questionId}>
          <Text as="p" weight="semibold" id={questionId}>
            {question.text}
          </Text>
          {question.vi && (
            <Text as="p" type="supporting">
              <span lang="vi">{question.vi}</span>
            </Text>
          )}
          <HStack gap={1} xstyle={sharedStyles.shadowingControls}>
            {question.choices.map((choice, choiceIndex) => (
              <Button
                key={choice}
                label={choice}
                children={<span className={stylex.props(styles.choiceLabel).className}>{choice}</span>}
                xstyle={styles.choice}
                variant="secondary"
                aria-pressed={answer === choiceIndex}
                onClick={() => {
                  setAnswer(choiceIndex);
                  onReveal();
                }}
              />
            ))}
          </HStack>
        </VStack>
      )}
      <Status>
        {question && answer !== null && (
          <Text as="p" weight="semibold">
            {answer === question.answer
              ? t("Correct")
              : t("Not quite — the answer is: {answer}", { answer: question.choices[question.answer] })}
          </Text>
        )}
      </Status>
      {revealed && (
        <ol aria-label={t("Transcript")} className={stylex.props(styles.lines).className}>
          {lesson.sentences.map((sentence) => (
            <li key={sentence.id}>
              <Text as="p" type="reading">
                {sentence.speaker && <span className={stylex.props(styles.speaker).className}>{sentence.speaker}</span>}
                {sentence.text}
              </Text>
              {sentence.vi && (
                <Text as="p" type="supporting">
                  <span lang="vi">{sentence.vi}</span>
                </Text>
              )}
            </li>
          ))}
        </ol>
      )}
    </VStack>
  );
}
