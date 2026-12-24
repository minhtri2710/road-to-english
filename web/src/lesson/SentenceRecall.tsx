import { useEffect, useRef, useState } from "react";

import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";

import { Status } from "../components/feedback";
import { IconLabel } from "../components/icons";
import { sharedStyles } from "../components/styles";
import type { StopMedia } from "../hooks/usePracticeMedia";
import { diffWords } from "../lib/dictation";
import { recognizeOnce } from "../lib/recognition";
import { speak, speechSupported } from "../lib/speech";
import { AnswerForm, WordDiffResult } from "./SentenceQuiz";
import { useT } from "../i18n";

// One attempt round: an answer said or typed is judged by its match; a revealed one by the learner.
type Result = { kind: "said" | "typed"; answer: string } | { kind: "revealed"; had: boolean | null };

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
  // Called once per attempt round.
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

  const show = (next: Result) => {
    resultFocus.current = true;
    setSayError(null);
    setResult(next);
  };
  const judge = (kind: "said" | "typed", answer: string) => {
    show({ kind, answer });
    recall(diffWords(answer, text).every((entry) => entry.kind === "correct"));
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

  return (
    <VStack gap={1}>
      <Text as="p" type="reading">
        <span lang="vi">{vi}</span>
      </Text>
      {result === null ? (
        <>
          <AnswerForm
            id={`recall-${id}`}
            label={t("Say or type it in English")}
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
                show({ kind: "revealed", had: null });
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
                <HStack gap={1} align="center" role="group" aria-label={t("Did you have it?")} xstyle={sharedStyles.shadowingControls}>
                  <Text as="span">{t("Did you have it?")}</Text>
                  {([true, false] as const).map((had) => (
                    <Button
                      key={String(had)}
                      label={had ? t("I had it") : t("Not yet")}
                      variant="secondary"
                      aria-pressed={result.had === had}
                      onClick={() => {
                        if (result.had === null) {
                          setResult({ kind: "revealed", had });
                          recall(had);
                        }
                      }}
                    />
                  ))}
                </HStack>
                <Status>
                  {result.had !== null && (
                    <Text as="p" type="supporting">
                      {result.had ? t("Counted as recalled.") : t("It will come back in review.")}
                    </Text>
                  )}
                </Status>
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
