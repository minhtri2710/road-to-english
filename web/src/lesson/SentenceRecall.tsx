import { useEffect, useRef, useState } from "react";

import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import * as stylex from "@stylexjs/stylex";

import { Status } from "../components/feedback";
import { IconLabel } from "../components/icons";
import { sharedStyles } from "../components/styles";
import type { StopMedia } from "../hooks/usePracticeMedia";
import { diffSpoken, diffWords } from "../lib/dictation";
import { recognizeOnce } from "../lib/recognition";
import { speak, speechSupported } from "../lib/speech";
import { AnswerForm, WordDiffResult } from "./SentenceQuiz";
import { useT } from "../i18n";

// Enlarged text wraps a long choice instead of pushing it off a narrow screen.
const styles = stylex.create({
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
});

// One attempt round. An exact match counts at once; several English sentences can be right for one
// Vietnamese prompt, so the learner judges any other answer, and a revealed one. Null until judged.
type Result = { kind: "said" | "typed"; answer: string; recalled: boolean | null } | { kind: "revealed"; recalled: boolean | null };

function matches(kind: "said" | "typed", answer: string, text: string): boolean {
  return (kind === "said" ? diffSpoken : diffWords)(answer, text).every((entry) => entry.kind === "correct");
}

// Recall: only the Vietnamese shows, and the learner produces the English.
export function SentenceRecall({
  id,
  text,
  vi,
  notes,
  targetWpm,
  speed,
  voice,
  pronunciationCheck,
  removed,
  recall,
  stopMedia,
}: {
  id: string;
  text: string;
  vi: string;
  notes?: string;
  targetWpm: number;
  speed: number;
  voice: number;
  pronunciationCheck: boolean;
  // The learner removed this sentence's card, which a recall doesn't bring back.
  removed: boolean;
  // Called once per attempt round, and not at all for a round the learner leaves unjudged.
  recall: (recalled: boolean) => void;
  stopMedia: StopMedia;
}) {
  const t = useT();
  const [typed, setTyped] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [round, setRound] = useState(0);
  const [listening, setListening] = useState(false);
  const [sayError, setSayError] = useState<string | null>(null);
  const recognitionRef = useRef<ReturnType<typeof recognizeOnce> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // A result replaces the control that produced it, so focus moves to the result.
  const resultFocus = useRef(false);

  useEffect(
    () => () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    },
    [],
  );

  // A round has one outcome: a result reached another way ends a Say it still listening, so its
  // late transcript is dropped.
  const show = (next: Result) => {
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    setListening(false);
    resultFocus.current = true;
    setSayError(null);
    setResult(next);
  };
  const judge = (kind: "said" | "typed", answer: string) => {
    const matched = matches(kind, answer, text);
    show({ kind, answer, recalled: matched ? true : null });
    if (matched) recall(true);
  };

  const sayIt = () => {
    stopMedia();
    setSayError(null);
    setListening(true);
    const recognition = recognizeOnce();
    recognitionRef.current = recognition;
    recognition.result.then(
      (transcript) => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        setListening(false);
        if (transcript.trim()) {
          judge("said", transcript);
        } else {
          setSayError(t("No speech detected. Try again."));
        }
      },
      (error: Error) => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        setListening(false);
        setSayError(error.name === "AbortError" ? null : error.message);
      },
    );
  };

  // Try again removes itself, so focus goes back to the answer field.
  const tryAgain = () => {
    setTyped("");
    setResult(null);
    setRound((current) => current + 1);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const matched = result !== null && result.kind !== "revealed" && matches(result.kind, result.answer, text);
  const question = result?.kind === "revealed" ? t("Did you have it?") : t("Another sentence can be right too. Does yours mean the same?");

  return (
    <VStack gap={1}>
      <Text as="p" type="reading">
        <span lang="vi">{vi}</span>
      </Text>
      {result === null ? (
        <>
          <AnswerForm
            id={`recall-${id}`}
            label={pronunciationCheck ? t("Say or type it in English") : t("Type it in English")}
            inputRef={inputRef}
            value={typed}
            onChange={setTyped}
            onSubmit={() => {
              if (typed.trim()) judge("typed", typed);
            }}
          />
          <HStack gap={1} xstyle={sharedStyles.shadowingControls}>
            {pronunciationCheck && (
              <Button
                label={listening ? t("Listening…") : t("Say it")}
                variant="secondary"
                isDisabled={listening}
                tooltip={listening ? t("Say the sentence") : undefined}
                onClick={sayIt}
              />
            )}
            <Button
              label={t("Show answer")}
              variant="ghost"
              onClick={() => {
                stopMedia();
                show({ kind: "revealed", recalled: null });
              }}
            />
          </HStack>
          <Status>
            {sayError && (
              <Text as="p" color="primary" xstyle={sharedStyles.error}>
                {sayError}
              </Text>
            )}
          </Status>
        </>
      ) : (
        <div
          tabIndex={-1}
          ref={(element) => {
            if (element && resultFocus.current) {
              resultFocus.current = false;
              element.focus();
            }
          }}
        >
          <VStack gap={1}>
            {result.kind === "revealed" ? (
              <>
                <Text as="p" type="reading">
                  {text}
                </Text>
                {notes && (
                  <Text as="p" type="supporting">
                    {notes}
                  </Text>
                )}
              </>
            ) : (
              <WordDiffResult
                text={text}
                answer={result.answer}
                verb={result.kind}
                checkId={round}
                notes={notes}
                targetWpm={targetWpm}
                speed={speed}
                voice={voice}
                stopMedia={stopMedia}
              />
            )}
            {(result.kind === "revealed" || !matched) && (
              <>
                <HStack gap={1} align="center" role="group" aria-label={question} xstyle={sharedStyles.shadowingControls}>
                  <Text as="span">{question}</Text>
                  {([true, false] as const).map((recalled) => {
                    const label = !recalled ? t("Not yet") : result.kind === "revealed" ? t("I had it") : t("My answer also works");
                    return (
                    <Button
                      key={String(recalled)}
                      label={label}
                      children={<span className={stylex.props(styles.choiceLabel).className}>{label}</span>}
                      xstyle={styles.choice}
                      variant="secondary"
                      aria-pressed={result.recalled === recalled}
                      onClick={() => {
                        if (result.recalled === null) {
                          setResult({ ...result, recalled });
                          recall(recalled);
                        }
                      }}
                    />
                    );
                  })}
                </HStack>
                <Status>
                  {result.recalled !== null && (
                    <Text as="p" type="supporting">
                      {result.recalled
                        ? t("Counted as recalled.")
                        : removed
                          ? t("You removed this sentence from review, so it won't come back.")
                          : t("It will come back in review.")}
                    </Text>
                  )}
                </Status>
              </>
            )}
            <HStack gap={1} xstyle={sharedStyles.shadowingControls}>
              <Button
                label={t("Listen")}
                children={<IconLabel icon="listen">{t("Listen")}</IconLabel>}
                variant="secondary"
                isDisabled={!speechSupported()}
                onClick={() => {
                  stopMedia();
                  speak(text, targetWpm, speed, { voice });
                }}
              />
              <Button label={t("Try again")} variant="secondary" onClick={tryAgain} />
            </HStack>
          </VStack>
        </div>
      )}
    </VStack>
  );
}
