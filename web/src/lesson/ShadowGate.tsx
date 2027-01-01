import { Fragment, useEffect, useRef, useState } from "react";

import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import * as stylex from "@stylexjs/stylex";

import { Status } from "../components/feedback";
import { IconLabel } from "../components/icons";
import { sharedStyles } from "../components/styles";
import type { StopMedia } from "../hooks/usePracticeMedia";
import { recognizeOnce } from "../lib/recognition";
import { hasWordsToSay, PASS_SCORE, scoreShadow, wordLevel, type ShadowScore, type WordLevel } from "../lib/shadowScore";
import { speak, speechSupported } from "../lib/speech";
import { useLang, useT } from "../i18n";
import { FeedbackCard, ScoreStrip, TypeInstead } from "./LearnView";

export const SLOW_SPEED = 0.75;

const RING_RADIUS = 25;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

const styles = stylex.create({
  gate: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--spacing-3)",
    padding: "var(--spacing-4)",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "var(--color-border)",
    borderRadius: "var(--radius-container)",
    backgroundColor: "var(--color-background-surface)",
  },
  row: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "var(--spacing-3)",
  },
  phase: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--spacing-0-5)",
    minWidth: 0,
    flex: "1 1 12rem",
  },
  phaseLabel: {
    fontSize: "var(--text-supporting-size)",
    lineHeight: "var(--text-supporting-leading)",
    fontWeight: "var(--font-weight-bold)",
    letterSpacing: "0.04em",
    textTransform: "uppercase",
  },
  speakLabel: { color: "var(--rte-color-speak)" },
  goodLabel: { color: "var(--color-success)" },
  fairLabel: { color: "var(--color-warning)" },
  missLabel: { color: "var(--color-error)" },
  // The round speak button: the one orange control, where the learner's own voice goes.
  sayIt: {
    width: "56px",
    height: "56px",
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    border: 0,
    borderRadius: "var(--radius-full)",
    backgroundColor: "var(--rte-color-speak)",
    color: "var(--color-on-accent)",
    boxShadow: "0 0 0 6px var(--rte-color-speak-muted)",
    cursor: "pointer",
    ":disabled": { cursor: "not-allowed", opacity: 0.6 },
    ":focus-visible": { outline: "2px solid var(--focus-outline-color)", outlineOffset: 8 },
  },
  ring: {
    position: "relative",
    width: "56px",
    height: "56px",
    flexShrink: 0,
  },
  ringNumber: {
    position: "absolute",
    inset: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontFamily: "var(--rte-font-mono)",
    fontSize: "1.125rem",
    fontWeight: "var(--font-weight-bold)",
    fontVariantNumeric: "tabular-nums",
  },
  words: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "baseline",
    gap: "var(--spacing-1) var(--spacing-2)",
    margin: 0,
    fontSize: "var(--rte-text-reading-size)",
    lineHeight: 2,
    fontWeight: "var(--font-weight-medium)",
  },
  word: {
    textUnderlineOffset: "6px",
  },
  // Enlarged text wraps the label instead of pushing the button off a narrow screen.
  wrapButton: {
    maxWidth: "100%",
    height: "auto",
    minHeight: "var(--size-element-md)",
    whiteSpace: "normal",
    textAlign: "start",
  },
  wrapLabel: {
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
  note: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "var(--spacing-2)",
    paddingInline: "var(--spacing-1)",
  },
  mono: {
    fontFamily: "var(--rte-font-mono)",
    color: "var(--color-text-primary)",
    fontVariantNumeric: "tabular-nums",
  },
  // A primary button in the speak color, for saying the sentence again.
  speakPrimary: {
    backgroundColor: "var(--rte-color-speak)",
    color: "var(--color-on-accent)",
  },
  heard: {
    fontSize: "var(--text-supporting-size)",
    fontWeight: "normal",
    color: "var(--color-text-secondary)",
  },
});

// Each level has its own underline, so the levels never rest on color alone.
const levelStyles = stylex.create({
  good: { color: "var(--color-success)", textDecoration: "underline double" },
  fair: { color: "var(--color-warning)", textDecorationLine: "underline", textDecorationStyle: "dotted", textDecorationThickness: "2px" },
  miss: { color: "var(--color-error)", textDecorationLine: "underline", textDecorationStyle: "solid", textDecorationThickness: "3px" },
});

const ringColors: Record<WordLevel, string> = {
  good: "var(--color-success)",
  fair: "var(--color-warning)",
  miss: "var(--color-error)",
};

const LEVEL_NAMES: Record<WordLevel, string> = { good: "clear", fair: "close", miss: "missed" };

export function ScoreRing({ score }: { score: number }) {
  const t = useT();
  const color = ringColors[wordLevel(score)];
  return (
    <div role="img" aria-label={t("Score {score} of 100", { score })} className={stylex.props(styles.ring).className}>
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
        <circle cx="28" cy="28" r={RING_RADIUS} fill="none" stroke="var(--color-background-muted)" strokeWidth="5" />
        <circle
          cx="28"
          cy="28"
          r={RING_RADIUS}
          fill="none"
          stroke={color}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={`${(score / 100) * RING_LENGTH} ${RING_LENGTH}`}
          transform="rotate(-90 28 28)"
        />
      </svg>
      <span aria-hidden="true" className={stylex.props(styles.ringNumber).className} style={{ color }}>
        {score}
      </span>
    </div>
  );
}

// Every reference word in its level's color and underline; a near or missed word shows what was heard,
// and an extra negative word says that it is extra.
export function ScoredWords({ result }: { result: ShadowScore }) {
  const t = useT();
  const uiLang = useLang();
  return (
    <p lang="en" className={stylex.props(styles.words).className}>
      {result.words.map((word, index) => (
        <Fragment key={index}>
          <span className={stylex.props(styles.word, levelStyles[word.level]).className}>
            {word.word}
            <VisuallyHidden>
              {" "}
              <span lang={uiLang}>
                {word.heard
                  ? t('({level}, heard "{heard}")', { level: t(LEVEL_NAMES[word.level]), heard: word.heard })
                  : word.extra
                    ? t("(extra)")
                    : t("({level})", { level: t(LEVEL_NAMES[word.level]) })}
              </span>
            </VisuallyHidden>
          </span>
          {word.extra && (
            <span aria-hidden="true" lang={uiLang} className={stylex.props(styles.heard).className}>
              {t("(extra)")}
            </span>
          )}
          {word.heard && word.level !== "good" && (
            <span aria-hidden="true" className={stylex.props(styles.heard).className}>
              ({word.heard})
            </span>
          )}
        </Fragment>
      ))}
    </p>
  );
}

function MicIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="7" y="2.5" width="6" height="10" rx="3" />
      <path d="M4 10a6 6 0 0 0 12 0M10 16v2" />
    </svg>
  );
}

type Check =
  | { status: "idle" }
  | { status: "listening" }
  | { status: "heard"; transcript: string; result: ShadowScore }
  | { status: "failed"; message: string };

// Shadow Gate for one sentence: say it, see each word scored, and pass at PASS_SCORE to unlock the next.
// Moving between sentences from the shadow bar: Previous, the locked Next, and the lesson's skips.
export interface GateNav {
  first: boolean;
  last: boolean;
  skipsLeft: number;
  skipsTotal: number;
  previous: () => void;
  next: () => void;
  skip: () => void;
}

export function ShadowGate({
  text,
  targetWpm,
  speed,
  voice,
  passed,
  busy,
  stopMedia,
  onChecked,
  onTyped,
  nav,
}: {
  text: string;
  targetWpm: number;
  speed: number;
  voice?: number;
  // Passed (or skipped) earlier — the only unlock source; a fresh score alone doesn't open Next.
  passed: boolean;
  // True while a Learn progress save is in flight.
  busy: boolean;
  stopMedia: StopMedia;
  onChecked: (result: ShadowScore) => void;
  // The learner typed the whole sentence correctly instead of saying it.
  onTyped: () => void;
  nav: GateNav;
}) {
  const t = useT();
  const [check, setCheck] = useState<Check>({ status: "idle" });
  const recognitionRef = useRef<ReturnType<typeof recognizeOnce> | null>(null);
  const sayItRef = useRef<HTMLButtonElement>(null);
  const canSpeak = speechSupported();
  const sayable = hasWordsToSay(text);

  useEffect(
    () => () => {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
    },
    [],
  );

  const sayIt = () => {
    stopMedia();
    setCheck({ status: "listening" });
    const recognition = recognizeOnce();
    recognitionRef.current = recognition;
    recognition.result.then(
      (transcript) => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        const result = scoreShadow(transcript, text);
        setCheck({ status: "heard", transcript, result });
        if (transcript.trim()) {
          onChecked(result);
        }
      },
      (error: Error) => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        setCheck(error.name === "AbortError" ? { status: "idle" } : { status: "failed", message: error.message });
      },
    );
  };

  // Try again removes the result and itself, so focus goes back to the speak button.
  const tryAgain = () => {
    setCheck({ status: "idle" });
    requestAnimationFrame(() => sayItRef.current?.focus());
  };

  const listening = check.status === "listening";
  const result = check.status === "heard" ? check.result : null;
  let label: { text: string; style: keyof typeof levelLabel };
  let hint: string;
  if (!sayable) {
    label = { text: t("Unlocked"), style: "good" };
    hint = t("This line has no words to say.");
  } else if (listening) {
    label = { text: t("Listening…"), style: "speak" };
    hint = t("Say the sentence now.");
  } else if (result && result.passed && passed) {
    label = { text: t("Unlocked · {score} points", { score: result.score }), style: "good" };
    hint = t("The next sentence is open.");
  } else if (result && result.passed) {
    // The score is real, but the pass isn't saved yet (or the save failed): no unlocked claim.
    label = { text: t("{score} points", { score: result.score }), style: "speak" };
    hint = t("Say it again any time to practise.");
  } else if (result) {
    label = { text: t("Not yet · {score} points", { score: result.score }), style: result.score >= 50 ? "fair" : "miss" };
    hint = passed
      ? t("Say it again any time to practise.")
      : t("Reach {score} to open the next sentence. Listen slowly, then try again.", { score: PASS_SCORE });
  } else if (passed) {
    label = { text: t("Unlocked"), style: "good" };
    hint = t("Say it again any time to practise.");
  } else {
    label = { text: t("Your turn"), style: "speak" };
    hint = t("Say the sentence. Reach {score} points to open the next one.", { score: PASS_SCORE });
  }

  const locked = !passed && !nav.last;
  const listenSlowly = () => {
    stopMedia();
    speak(text, targetWpm, SLOW_SPEED, { voice });
  };

  return (
    <VStack gap={2}>
      <section aria-label={t("Shadow Gate")} className={stylex.props(styles.gate).className}>
        <div className={stylex.props(styles.row).className}>
          {result ? (
            <ScoreRing score={result.score} />
          ) : (
            <button
              ref={sayItRef}
              type="button"
              aria-label={listening ? t("Listening") : t("Say the sentence")}
              data-shortcut="speak"
              disabled={listening || busy || !sayable}
              className={stylex.props(styles.sayIt).className}
              onClick={sayIt}
            >
              <MicIcon />
            </button>
          )}
          <div className={stylex.props(styles.phase).className}>
            <span className={stylex.props(styles.phaseLabel, levelLabel[label.style]).className}>{label.text}</span>
            <Text type="supporting">{hint}</Text>
          </div>
          <ScoreStrip text={text} result={result} />
          <HStack gap={1} wrap="wrap">
            {result && <Button label={t("Try again")} variant="secondary" data-shortcut="retry" onClick={tryAgain} />}
            <Button
              label={t("Next")}
              variant={locked ? "secondary" : "primary"}
              data-shortcut="next"
              isDisabled={nav.last || locked}
              tooltip={nav.last ? t("This is the last sentence") : locked ? t("Reach {score} points or skip to unlock", { score: PASS_SCORE }) : undefined}
              icon={locked ? <LockIcon /> : undefined}
              onClick={nav.next}
            />
          </HStack>
        </div>
        <div className={stylex.props(styles.note).className}>
          <HStack gap={1} wrap="wrap" align="center">
            <Button
              label={t("Listen")}
              children={<IconLabel icon="listen">{t("Listen")}</IconLabel>}
              variant="secondary"
              data-shortcut="listen"
              isDisabled={!canSpeak || listening}
              onClick={() => {
                stopMedia();
                speak(text, targetWpm, speed, { voice });
              }}
            />
            <Button
              label={t("Listen slowly {speed}×", { speed: SLOW_SPEED })}
              variant="ghost"
              data-shortcut="slow"
              xstyle={styles.wrapButton}
              children={<span className={stylex.props(styles.wrapLabel).className}>{t("Listen slowly {speed}×", { speed: SLOW_SPEED })}</span>}
              isDisabled={!canSpeak || listening}
              onClick={listenSlowly}
            />
          </HStack>
          <HStack gap={1} wrap="wrap" align="center">
            <Button
              label={t("Previous")}
              variant="ghost"
              data-shortcut="previous"
              isDisabled={nav.first}
              tooltip={nav.first ? t("This is the first sentence") : undefined}
              onClick={nav.previous}
            />
            {!locked && (
              <Text type="supporting">
                {t("Skips left:")}{" "}
                <span className={stylex.props(styles.mono).className}>
                  {nav.skipsLeft}/{nav.skipsTotal}
                </span>
              </Text>
            )}
            {locked && (
              <Button
                label={t("Skip ({left} of {total} left)", { left: nav.skipsLeft, total: nav.skipsTotal })}
                variant="ghost"
                isDisabled={nav.skipsLeft === 0 || busy}
                tooltip={nav.skipsLeft === 0 ? t("No skips left in this lesson") : undefined}
                onClick={nav.skip}
              />
            )}
          </HStack>
        </div>
        <Status>
          {result && (
            <VStack gap={1}>
              <ScoredWords result={result} />
              <Text type="supporting">{t("The score compares the words your browser heard. It does not judge individual sounds.")}</Text>
              <VisuallyHidden>
                {result.passed && passed
                  ? t("Score {score}. Next sentence unlocked.", { score: result.score })
                  : result.passed || passed
                    ? t("Score {score}.", { score: result.score })
                    : t("Score {score}. Reach {pass} to unlock the next sentence.", { score: result.score, pass: PASS_SCORE })}
              </VisuallyHidden>
            </VStack>
          )}
          {check.status === "failed" && (
            <Text as="p" color="primary" xstyle={sharedStyles.error}>
              {check.message}
            </Text>
          )}
        </Status>
        {check.status === "failed" && <Button label={t("Try again")} variant="ghost" onClick={tryAgain} />}
      </section>
      {result && !result.passed && (
        <FeedbackCard result={result}>
          <Button
            label={t("Listen slowly {speed}×", { speed: SLOW_SPEED })}
            variant="secondary"
            xstyle={styles.wrapButton}
            children={<span className={stylex.props(styles.wrapLabel).className}>{t("Listen slowly {speed}×", { speed: SLOW_SPEED })}</span>}
            isDisabled={!canSpeak}
            onClick={listenSlowly}
          />
          <Button
            label={t("Say it again")}
            variant="primary"
            xstyle={[styles.speakPrimary, styles.wrapButton]}
            children={<span className={stylex.props(styles.wrapLabel).className}>{t("Say it again")}</span>}
            onClick={tryAgain}
          />
        </FeedbackCard>
      )}
      {!passed && !(result?.passed ?? false) && <TypeInstead text={text} busy={busy} onPassed={onTyped} />}
    </VStack>
  );
}

function LockIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="9" width="12" height="8.5" rx="2" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </svg>
  );
}

const levelLabel = {
  speak: styles.speakLabel,
  good: styles.goodLabel,
  fair: styles.fairLabel,
  miss: styles.missLabel,
};
