import { useEffect, useRef, useState } from "react";

import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuDivider,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import * as stylex from "@stylexjs/stylex";

import type { Lesson } from "../api/lessons";
import { Alert, ErrorMessage, Status, ViewHeading } from "../components/feedback";
import { IconLabel } from "../components/icons";
import { sharedStyles } from "../components/styles";
import { useLesson } from "../hooks/lessons";
import { useLearnProgress } from "../hooks/useLearnProgress";
import { useLessonProgress } from "../hooks/useLessonProgress";
import { usePracticeMedia } from "../hooks/usePracticeMedia";
import type { PracticeMode } from "../lib/progress";
import { LEARN_MODE_KEY, SKIPS_PER_LESSON } from "../lib/learnProgress";
import { PRONUNCIATION_CHECK_KEY, readPref, writePref } from "../lib/prefs";
import { recognitionSupported } from "../lib/recognition";
import { hasWordsToSay } from "../lib/shadowScore";
import { speechSupported, stopSpeaking } from "../lib/speech";
import { loadStressDict, type StressDict } from "../lib/stress";
import type { NewCard, VocabCard } from "../lib/vocab";
import { splitWords } from "../lib/words";
import { TextCover } from "../library/LessonCard";
import { FreeSpeaking } from "./FreeSpeaking";
import { GuidedShadowing } from "./GuidedShadowing";
import { LessonListen } from "./LessonListen";
import { SentenceCard, type LessonMode } from "./SentenceCard";
import { LearnTranscript } from "./LearnView";
import { LearnSentence } from "./LearnSentence";
import { LessonSummary, type SummaryProps } from "./LessonSummary";
import { useT } from "../i18n";

const styles = stylex.create({
  // A text-only button at the column's start, shifted by its padding so its label lines up with the title.
  flushStart: {
    marginInlineStart: "calc(-1 * var(--spacing-3))",
  },
  // The WPM target as quiet metadata, as on the library cards.
  wpm: {
    backgroundColor: "var(--color-background-muted)",
    color: "var(--color-text-secondary)",
    fontFamily: "var(--rte-font-mono)",
  },
  // The lesson's title and controls beside its sentences on wide screens, where they stay in view; above them
  // on narrow ones, and in Learn mode one sentence at a time, which takes the full width for its transcript.
  layout: {
    display: "grid",
    gridTemplateColumns: { default: "minmax(0, 22rem) minmax(0, 1fr)", "@media (max-width: 1023px)": "minmax(0, 48rem)" },
    gap: { default: "var(--spacing-10)", "@media (max-width: 1023px)": "var(--spacing-4)" },
    alignItems: "start",
  },
  stacked: {
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: "var(--spacing-4)",
  },
  intro: {
    minWidth: 0,
    position: { default: "sticky", "@media (max-width: 1023px)": "static" },
    top: "var(--spacing-6)",
  },
  introStacked: {
    position: "static",
  },
  practice: {
    minWidth: 0,
  },
  // The library card's cover, carried onto the lesson beside its sentences.
  cover: {
    display: { default: "block", "@media (max-width: 1023px)": "none" },
    borderRadius: "var(--radius-container)",
  },
  // The stage and shadow bar, with the transcript beside them on wide screens and below on narrow ones.
  learnLayout: {
    display: "grid",
    gridTemplateColumns: { default: "minmax(0, 1.6fr) minmax(0, 1fr)", "@media (max-width: 1023px)": "minmax(0, 1fr)" },
    gap: "var(--spacing-6)",
    alignItems: "start",
  },
  // The player and its caption strip share one dark frame.
  player: {
    overflow: "hidden",
    borderRadius: "var(--radius-container)",
    backgroundColor: "#0A0C0F",
    boxShadow: "var(--shadow-low)",
  },
  video: {
    width: "100%",
    aspectRatio: "16 / 9",
  },
  // Captions sit under the video, not over it, so they never cover the player's controls.
  caption: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "var(--spacing-0-5)",
    padding: "var(--spacing-3) var(--spacing-4)",
    textAlign: "center",
  },
  captionEn: {
    margin: 0,
    color: "#FFFFFF",
    fontSize: "1.375rem",
    lineHeight: 1.45,
    fontWeight: "var(--font-weight-medium)",
  },
  captionVi: {
    margin: 0,
    color: "#C9CED6",
    fontSize: "1rem",
    lineHeight: 1.5,
  },
  toolbar: {
    flexWrap: "wrap",
    alignItems: "center",
  },
  // Enlarged text wraps the modes onto more rows instead of scrolling the page.
  modeControl: {
    flexWrap: "wrap",
    maxWidth: "100%",
  },
  // Enlarged text wraps the label instead of pushing the button off a narrow screen.
  wrapButton: {
    alignSelf: "start",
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
  displayMenu: {
    backgroundColor: "var(--color-background-popover)",
  },
  autoHideLabel: {
    whiteSpace: "normal",
    overflow: "visible",
    textOverflow: "clip",
  },
});

// The lesson's path, in order: each step is a lesson mode, and any can be opened at any time.
type Step = LessonMode | "listen" | "free";

function DoneIcon() {
  return (
    <svg viewBox="0 0 16 16" width="100%" height="100%" fill="none" stroke="var(--color-success)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m3 8 3 3 7-7" />
    </svg>
  );
}

const SPEEDS = ["0.5", "0.75", "1"] as const;

function readPronunciationCheck(): boolean {
  return readPref(PRONUNCIATION_CHECK_KEY) === "on";
}

const AUTO_HIDE_TEXT_KEY = "road-to-english.autoHideText";

function readAutoHideText(): boolean {
  return readPref(AUTO_HIDE_TEXT_KEY) === "on";
}

interface LessonDetailProps extends SummaryProps {
  onBack: () => void;
  savedCardIds: Set<string>;
  addCard: (input: NewCard) => Promise<void>;
  removeCard: (id: string) => Promise<VocabCard>;
  undoRemove: (tombstone: VocabCard) => Promise<boolean>;
  recordPractice: (options: { newCard: boolean }) => Promise<void>;
  completedLessons: Set<string>;
  markLessonComplete: (lessonId: string) => Promise<void>;
  takeHeadingFocus: () => boolean;
  // The review deck, tombstones included; the summary reads this lesson's sentence cards from it.
  cards?: VocabCard[];
}

export function LibraryLessonDetail({ id, ...props }: LessonDetailProps & { id: string }) {
  const t = useT();
  const { data, loading, error } = useLesson(id);

  if (error) {
    return (
      <VStack gap={3}>
        <ViewHeading takeFocus={props.takeHeadingFocus}>{t("Lesson unavailable")}</ViewHeading>
        <ErrorMessage error={error} subject="lesson" />
        <Button label={t("Back to lessons")} variant="ghost" onClick={props.onBack} />
      </VStack>
    );
  }

  // useLesson starts loading for an id, so data is null only while loading.
  if (loading || !data) {
    return <Text as="p">{t("Loading lesson...")}</Text>;
  }

  return <LessonDetail lesson={data} {...props} />;
}

export function LessonDetail({
  lesson: data,
  onBack,
  savedCardIds,
  addCard,
  removeCard,
  undoRemove,
  recordPractice,
  completedLessons,
  markLessonComplete,
  takeHeadingFocus,
  cards = [],
  ...summaryProps
}: LessonDetailProps & { lesson: Lesson }) {
  const t = useT();
  const completed = completedLessons.has(data.id);
  const [mode, setMode] = useState<Step>("shadow");
  // Listen first: the whole-lesson playback, and whether it reached the end this visit.
  const [listenPlaying, setListenPlaying] = useState(false);
  const [heard, setHeard] = useState(false);
  const [listenRevealed, setListenRevealed] = useState(false);
  const stepsRef = useRef<HTMLDivElement>(null);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>("1");
  const [loopingSentenceId, setLoopingSentenceId] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [showVietnamese, setShowVietnamese] = useState(false);
  const [showStress, setShowStress] = useState(false);
  // Loaded on the first "Stress" press, so the dictionary chunk stays out of every other visit.
  const [stressDict, setStressDict] = useState<StressDict | "loading" | "failed" | null>(null);
  const loadedStressDict = typeof stressDict === "object" ? stressDict : null;
  const [pronunciationCheck, setPronunciationCheck] = useState(readPronunciationCheck);
  const [autoHideText, setAutoHideText] = useState(readAutoHideText);
  // Sentences whose text is hidden in shadow mode, for this lesson visit.
  const [hiddenText, setHiddenText] = useState<ReadonlySet<string>>(new Set());
  const setTextHidden = (sentenceId: string, hidden: boolean) =>
    setHiddenText((current) => {
      const next = new Set(current);
      if (hidden) next.add(sentenceId);
      else next.delete(sentenceId);
      return next;
    });
  // The sentence whose video clip played last, captioned under the video.
  const [clipSentenceId, setClipSentenceId] = useState<string | null>(null);

  // The sentence the learner asked to see one at a time, or null for the full list; per visit.
  const [requestedIndex, setRequestedIndex] = useState<number | null>(null);
  // Learn mode (Shadow Gate) in the guided view. The mode is a device preference; the sentences passed or
  // skipped and the skips used are saved per lesson, backed up and synced.
  const [learn, setLearnState] = useState(() => readPref(LEARN_MODE_KEY) === "on");
  const setLearn = (on: boolean) => {
    writePref(LEARN_MODE_KEY, on ? "on" : null);
    setLearnState(on);
  };
  // Learn progress renders only what committed: a pending read shows loading, a failed one an Alert.
  const learnState = useLearnProgress(data.id);
  const passedIds = new Set(learnState.progress?.passed ?? []);
  // A line without words has nothing to say, so it opens with the sentence before it. Not saved.
  for (const { id, text } of data.sentences) {
    if (passedIds.has(id)) continue;
    if (hasWordsToSay(text)) break;
    passedIds.add(id);
  }
  // An imported row can exceed the lesson's skip budget; it just can't gain more.
  const skipsLeft = Math.max(0, SKIPS_PER_LESSON - (learnState.progress?.skipsUsed ?? 0));
  const failedChange = learnState.failed;
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const displayButtonRef = useRef<HTMLButtonElement>(null);
  const pronunciationSupported = recognitionSupported();
  const [selectedWord, setSelectedWord] = useState<{
    sentenceId: string;
    text: string;
  } | null>(null);
  const [spokenWord, setSpokenWord] = useState<{
    sentenceId: string;
    charIndex: number;
  } | null>(null);
  // A1 blanks offer a word bank drawn from the whole lesson.
  const bankWords =
    data.level === "A1" ? data.sentences.flatMap((sentence) => splitWords(sentence.text)) : undefined;
  const { stopMedia, video } = usePracticeMedia(data.videoId, () => {
    setLoopingSentenceId(null);
    setSpokenWord(null);
    setListenPlaying(false);
  });
  // Opening and closing the disclosure disables or removes the focused control, so focus moves across.
  const disclosureFocus = useRef<"enable" | "display" | null>(null);
  const takeDisclosureFocus = (target: "enable") => (element: HTMLElement | null) => {
    if (element && disclosureFocus.current === target && !element.hasAttribute("disabled")) {
      disclosureFocus.current = null;
      element.focus();
    }
  };
  useEffect(() => {
    if (!disclosureOpen && disclosureFocus.current === "display") {
      disclosureFocus.current = null;
      displayButtonRef.current?.focus();
    }
  }, [disclosureOpen]);
  const { hasPracticed, allAttempted, practice, practiceFree, missed, miss, missedSentences, recall, reviewSaveFailed, saveFailed, saveCompletion } =
    useLessonProgress(data, completed, recordPractice, markLessonComplete);
  const everySentence = (...modes: PracticeMode[]) =>
    data.sentences.every((sentence) => modes.some((practiceMode) => hasPracticed(sentence.id, practiceMode)));
  // Recall needs the Vietnamese and Speak the lesson's prompt; a lesson the learner imported has neither.
  const steps: { value: Step; label: string; done: boolean }[] = [
    { value: "listen", label: t("Listen first"), done: heard },
    { value: "dictation", label: t("Dictation"), done: everySentence("dictation") },
    { value: "blank", label: t("Fill the blank"), done: everySentence("blank") },
    { value: "shadow", label: t("Shadow"), done: everySentence("recording", "check") },
    ...(data.sentences.every((sentence) => sentence.vi)
      ? [{ value: "recall" as const, label: t("Recall"), done: everySentence("recall") }]
      : []),
    ...(data.prompt ? [{ value: "free" as const, label: t("Speak"), done: hasPracticed("", "free") }] : []),
  ];
  const openStep = (step: Step) => {
    setMode(step);
    setRequestedIndex(null);
    stopMedia({ keepVideo: true });
  };
  // A button that opens a step removes itself, so focus goes to that step in the guide.
  const goToStep = (step: Step) => {
    openStep(step);
    stepsRef.current?.querySelector<HTMLElement>(`[data-value="${step}"]`)?.focus();
  };
  const currentStep = steps.findIndex((step) => step.value === mode);
  const nextStep = steps[currentStep]?.done ? steps[currentStep + 1] : undefined;
  // With autoHideText on, a sentence's first recording or check this visit hides its text.
  const shadowPractice = (sentenceId: string, mode: PracticeMode) => {
    const first = !(["recording", "check"] as const).some((shadowMode) => hasPracticed(sentenceId, shadowMode));
    practice(sentenceId, mode);
    if (first && autoHideText) {
      setTextHidden(sentenceId, true);
    }
  };

  const learnAvailable = pronunciationSupported && pronunciationCheck;
  const learnOn = learn && learnAvailable;
  // Learn mode navigates only inside the committed open prefix: the first unpassed sentence, or the
  // last one once every sentence passed. A stale request from Free mode or a reset clamps to it.
  const firstUnpassed = data.sentences.findIndex((sentence) => !passedIds.has(sentence.id));
  const lastOpen = firstUnpassed === -1 ? data.sentences.length - 1 : firstUnpassed;
  const guidedIndex =
    learn && learnAvailable && learnState.progress && requestedIndex !== null
      ? Math.min(requestedIndex, lastOpen)
      : requestedIndex;
  // A clamped request is reconciled to the index shown: a stale cursor from Free mode or an older
  // open edge cannot jump forward when the next sentence passes.
  useEffect(() => {
    if (requestedIndex !== guidedIndex) setRequestedIndex(guidedIndex);
  }, [requestedIndex, guidedIndex]);
  // Learn mode one sentence at a time: the stage and shadow bar, with the transcript beside them.
  const learnGuided = learnOn && guidedIndex !== null;
  // Learn has no Loop, so a loop left on would start again on the way back to Free.
  useEffect(() => {
    if (learnGuided) setLoopingSentenceId(null);
  }, [learnGuided]);
  // Bumped on a committed Start over so the sentence's own state resets with it.
  const [learnRun, setLearnRun] = useState(0);
  // One handler for Start over and its failed-save retry: the UI resets only once the commit lands.
  const resetLearn = async () => {
    if (await learnState.commit({ kind: "reset" })) {
      stopMedia();
      setScores(new Map());
      setRequestedIndex((current) => (current === null ? null : 0));
      setLearnRun((run) => run + 1);
    }
  };
  // In Learn mode the video's caption follows the sentence being learned; elsewhere, the last clip played.
  const captionId = learnGuided ? data.sentences[guidedIndex].id : clipSentenceId;
  const clipSentence = data.sentences.find((sentence) => sentence.id === captionId) ?? null;
  // This visit's best score per sentence, for the transcript.
  const [scores, setScores] = useState<ReadonlyMap<string, number>>(new Map());

  // Props shared by every sentence's card, in the list and the guided view.
  const cardProps = {
    lesson: data,
    mode: mode === "listen" || mode === "free" ? "shadow" : mode,
    speed,
    video,
    stopMedia,
    showTranscript,
    showVietnamese,
    stressDict: showStress ? loadedStressDict : null,
    setTextHidden,
    selectedWord,
    setSelectedWord,
    spokenWord,
    setSpokenWord,
    loopingSentenceId,
    setLoopingSentenceId,
    // Learn mode's Shadow Gate takes over the check, so the card does not offer a second one.
    pronunciationCheck: pronunciationSupported && pronunciationCheck && !(learn && guidedIndex !== null),
    practice,
    shadowPractice,
    miss,
    recall,
    bankWords,
    savedCardIds,
    removedCardIds: new Set(cards.filter((card) => card.deletedAt !== null).map((card) => card.id)),
    addCard,
    removeCard,
    undoRemove,
    onPlayClip: setClipSentenceId,
  };
  const activeSentenceId = spokenWord?.sentenceId ?? loopingSentenceId ?? clipSentenceId;

  useEffect(() => {
    return () => {
      if (speechSupported()) {
        stopSpeaking();
      }
    };
  }, []);

  return (
    <div className={stylex.props(styles.layout, learnGuided && styles.stacked).className}>
      <VStack gap={4} xstyle={[styles.intro, learnGuided && styles.introStacked]}>
        <HStack justify="between" align="center" wrap="wrap">
          <Button label={t("Back to lessons")} variant="ghost" xstyle={styles.flushStart} onClick={onBack}>
            <IconLabel icon="back">{t("Back to lessons")}</IconLabel>
          </Button>
          <HStack gap={1} align="center">
            <Badge label={t("{wpm} WPM", { wpm: data.targetWpm })} variant="info" xstyle={styles.wpm} />
            {completed && <Badge label={t("Practised")} variant="success" />}
          </HStack>
        </HStack>
        {!data.videoId && !learnGuided && <TextCover id={data.id} title={data.title} level={data.level} xstyle={styles.cover} />}
        <VStack gap={1}>
          <ViewHeading takeFocus={takeHeadingFocus} xstyle={sharedStyles.pageTitle}>{data.title}</ViewHeading>
          <Text type="supporting">{t("Level {level}", { level: data.level })}</Text>
        </VStack>
        <HStack gap={2} xstyle={styles.toolbar}>
          <SegmentedControl
            label={t("Lesson mode")}
            xstyle={styles.modeControl}
            ref={stepsRef}
            value={mode}
            onChange={(nextMode) => openStep(nextMode as Step)}
          >
            {steps.map((step) => (
              <SegmentedControlItem
                key={step.value}
                value={step.value}
                label={step.label}
                icon={step.done ? <DoneIcon /> : undefined}
                aria-describedby={step.done ? "lesson-step-done" : undefined}
              />
            ))}
          </SegmentedControl>
          {/* Describes each step that carries the done mark. */}
          <VisuallyHidden id="lesson-step-done">{t("Done this visit")}</VisuallyHidden>
          <DropdownMenu
            button={{ label: t("Display"), variant: "secondary", ref: (element) => {
              displayButtonRef.current = element;
            } }}
            isMenuOpen={displayOpen}
            onOpenChange={setDisplayOpen}
            menuWidth={360}
            xstyle={styles.displayMenu}
          >
            <DropdownMenuRadioGroup
              label={t("Playback speed")}
              value={speed}
              onChange={(nextSpeed) => setSpeed(nextSpeed as (typeof SPEEDS)[number])}
            >
              {SPEEDS.map((value) => (
                <DropdownMenuRadioItem key={value} value={value} label={`${value}x`} />
              ))}
            </DropdownMenuRadioGroup>
            {mode === "shadow" && (
              <>
                <DropdownMenuDivider />
                <DropdownMenuCheckboxItem
                  label={t("Transcript")}
                  value={showTranscript}
                  onChange={setShowTranscript}
                />
                <DropdownMenuCheckboxItem
                  label={t("Vietnamese")}
                  value={showVietnamese}
                  onChange={setShowVietnamese}
                />
                <DropdownMenuCheckboxItem
                  label={t("Stress")}
                  value={showStress}
                  onChange={(pressed) => {
                    setShowStress(pressed);
                    if (pressed && (stressDict === null || stressDict === "failed")) {
                      setStressDict("loading");
                      loadStressDict().then(setStressDict, () => setStressDict("failed"));
                    }
                  }}
                />
                <DropdownMenuCheckboxItem
                  label={t("One at a time")}
                  value={guidedIndex !== null}
                  onChange={(pressed) => {
                    stopMedia({ keepVideo: true });
                    setRequestedIndex(pressed ? 0 : null);
                  }}
                />
                <DropdownMenuCheckboxItem
                  label={t("Pronunciation check")}
                  value={pronunciationSupported && pronunciationCheck}
                  isDisabled={!pronunciationSupported}
                  hasCloseOnSelect
                  onChange={(pressed) => {
                    if (pressed) {
                      setDisplayOpen(false);
                      disclosureFocus.current = "enable";
                      setDisclosureOpen(true);
                    } else {
                      writePref(PRONUNCIATION_CHECK_KEY, null);
                      setPronunciationCheck(false);
                    }
                  }}
                />
                <DropdownMenuCheckboxItem
                  label={<span {...stylex.props(styles.autoHideLabel)}>{t("Hide each sentence after I practise it")}</span>}
                  value={autoHideText}
                  onChange={(checked) => {
                    writePref(AUTO_HIDE_TEXT_KEY, checked ? "on" : null);
                    setAutoHideText(checked);
                  }}
                />
              </>
            )}
          </DropdownMenu>
        </HStack>
        {!completed && !heard && mode !== "listen" && (
          <Button
            label={t("Start by hearing the whole lesson")}
            children={<span className={stylex.props(styles.wrapLabel).className}>{t("Start by hearing the whole lesson")}</span>}
            variant="primary"
            xstyle={styles.wrapButton}
            onClick={() => goToStep("listen")}
          />
        )}
          {mode === "shadow" && (
          <Status>
            {showStress && stressDict === "failed" && (
              <Text as="p" color="primary" xstyle={sharedStyles.error}>
                {t("Stress marks could not be loaded.")}
              </Text>
            )}
          </Status>
        )}
      </VStack>
      <VStack gap={4} xstyle={styles.practice}>
        {data.videoId && (
          <VStack gap={1}>
            <div className={stylex.props(styles.player).className}>
              <div ref={video.containerRef} className={stylex.props(styles.video).className} />
              {/* Hidden text stays hidden in the caption too, as do the lesson's text in Listen first and the answer to type. */}
              {clipSentence && showTranscript && !hiddenText.has(clipSentence.id) && (mode === "shadow" || (mode === "listen" && listenRevealed)) && (
                <div data-testid="video-caption" className={stylex.props(styles.caption).className}>
                  <p lang="en" className={stylex.props(styles.captionEn).className}>{clipSentence.text}</p>
                  {showVietnamese && clipSentence.vi && (
                    <p lang="vi" className={stylex.props(styles.captionVi).className}>{clipSentence.vi}</p>
                  )}
                </div>
              )}
            </div>
            <Status>
              {video.status === "loading" && (
                <Text as="p" type="supporting">
                  {t("Loading video…")}
                </Text>
              )}
              {video.status === "failed" && (
                <Text as="p" color="primary" xstyle={sharedStyles.error}>
                  {t("The video couldn't load. You can keep practising with Listen.")}
                </Text>
              )}
            </Status>
            <Text as="p" type="supporting">
              {t("Video from YouTube; playing it connects to YouTube.")}
            </Text>
          </VStack>
        )}
        {mode === "shadow" && showStress && loadedStressDict && (
          <Text as="p" type="supporting">
            {t(
              "Stress and intonation marks are auto-generated from a pronunciation dictionary and simple rules. They may be wrong.",
            )}
          </Text>
        )}
        {mode === "shadow" && !pronunciationSupported && (
          <Text as="p" type="supporting">
            {t("Pronunciation check disabled: speech recognition is not supported in this browser.")}
          </Text>
        )}
        {mode === "shadow" && disclosureOpen && (
          <Card padding={3} xstyle={sharedStyles.sentence}>
            <VStack gap={1}>
              <Text as="p">
                {t(
                  "Pronunciation check uses your browser's speech recognition. In Chrome, your voice may be sent to Google's servers to be transcribed unless the browser recognises it on this device. Nothing is sent to road-to-english.",
                )}
              </Text>
              <HStack gap={1}>
                <Button
                  ref={takeDisclosureFocus("enable")}
                  label={t("Enable")}
                  variant="primary"
                  onClick={() => {
                    writePref(PRONUNCIATION_CHECK_KEY, "on");
                    setPronunciationCheck(true);
                    disclosureFocus.current = "display";
                    setDisclosureOpen(false);
                  }}
                />
                <Button
                  label={t("Cancel")}
                  variant="ghost"
                  onClick={() => {
                    disclosureFocus.current = "display";
                    setDisclosureOpen(false);
                  }}
                />
              </HStack>
            </VStack>
          </Card>
        )}
        {reviewSaveFailed && <Alert>{t("Couldn't add a missed sentence to review.")}</Alert>}
        {mode === "listen" ? (
          <LessonListen
            lesson={data}
            speed={Number(speed)}
            playing={listenPlaying}
            setPlaying={setListenPlaying}
            heard={heard}
            onHeard={() => setHeard(true)}
            revealed={listenRevealed}
            onReveal={() => setListenRevealed(true)}
            stopMedia={stopMedia}
          />
        ) : mode === "free" && data.prompt ? (
          <FreeSpeaking prompt={data.prompt} stopMedia={stopMedia} onTake={practiceFree} />
        ) : guidedIndex !== null ? (
          <div className={stylex.props(learnGuided && styles.learnLayout).className}>
            <GuidedShadowing
              index={guidedIndex}
              count={data.sentences.length}
              step={(index) => {
                stopMedia();
                setRequestedIndex(index);
              }}
              gate={{
                available: learnAvailable,
                on: learnOn,
                setOn: setLearn,
                skipsLeft,
                progressCount: learnState.progress ? passedIds.size : null,
                started: (learnState.progress?.passed.length ?? 0) > 0 || skipsLeft < SKIPS_PER_LESSON,
                saving: learnState.saving,
                retrySave:
                  failedChange && learnState.progress
                    ? failedChange.kind === "reset"
                      ? () => void resetLearn()
                      : () => void learnState.commit(failedChange)
                    : null,
                startOver: () => void resetLearn(),
              }}
            >
              {(go) =>
                learnOn ? (
                  learnState.loadFailed ? (
                    <VStack gap={1}>
                      <Alert>{t("Couldn't load Learn progress.")}</Alert>
                      <Button
                        label={t("Try again")}
                        variant="secondary"
                        onClick={() => void learnState.reload()}
                      />
                    </VStack>
                  ) : learnState.progress === null ? (
                    <Status>
                      <Text as="p" type="supporting">
                        {t("Loading Learn progress…")}
                      </Text>
                    </Status>
                  ) : (
                    <LearnSentence
                      key={`${learnRun}:${data.sentences[guidedIndex].id}`}
                      lesson={data}
                      index={guidedIndex}
                      go={go}
                      speed={speed}
                      setSpeed={(next) => setSpeed(next as (typeof SPEEDS)[number])}
                      speeds={SPEEDS}
                      passed={passedIds.has(data.sentences[guidedIndex].id)}
                      skipsLeft={skipsLeft}
                      busy={learnState.saving}
                      showVietnamese={showVietnamese}
                      stressDict={showStress ? loadedStressDict : null}
                      stopMedia={stopMedia}
                      onChecked={(result) => {
                        const { id } = data.sentences[guidedIndex];
                        shadowPractice(id, "check");
                        setScores((current) => new Map(current).set(id, Math.max(result.score, current.get(id) ?? 0)));
                        if (result.passed) void learnState.commit({ kind: "pass", sentenceId: id });
                      }}
                      onTyped={() => {
                        const { id } = data.sentences[guidedIndex];
                        practice(id, "dictation");
                        void learnState.commit({ kind: "pass", sentenceId: id });
                      }}
                      onSkip={() =>
                        learnState.commit({ kind: "skip", sentenceId: data.sentences[guidedIndex].id })
                      }
                      savedCardIds={savedCardIds}
                      addCard={addCard}
                      removeCard={removeCard}
                      undoRemove={undoRemove}
                    />
                  )
                ) : (
                  // Keyed so a step to another sentence starts its practice afresh.
                  <SentenceCard
                    key={data.sentences[guidedIndex].id}
                    sentence={data.sentences[guidedIndex]}
                    textHidden={hiddenText.has(data.sentences[guidedIndex].id)}
                    active={activeSentenceId === data.sentences[guidedIndex].id}
                    {...cardProps}
                  />
                )
              }
            </GuidedShadowing>
            {learnGuided && learnState.progress !== null && !learnState.loadFailed && (
              <LearnTranscript
                sentences={data.sentences}
                current={guidedIndex}
                passed={passedIds}
                scores={scores}
                showVietnamese={showVietnamese}
                onOpen={(index) => {
                  stopMedia();
                  setRequestedIndex(index);
                }}
              />
            )}
          </div>
        ) : (
          <VStack as="ol" gap={2} padding={0}>
            {data.sentences.map((sentence) => (
              <li key={sentence.id}>
                <SentenceCard
                  key={sentence.id}
                  sentence={sentence}
                  textHidden={hiddenText.has(sentence.id)}
                  active={activeSentenceId === sentence.id}
                  {...cardProps}
                />
              </li>
            ))}
          </VStack>
        )}
        {nextStep && (
          <Button
            label={t("Continue to {step}", { step: nextStep.label })}
            children={<span className={stylex.props(styles.wrapLabel).className}>{t("Continue to {step}", { step: nextStep.label })}</span>}
            variant="primary"
            xstyle={styles.wrapButton}
            onClick={() => goToStep(nextStep.value)}
          />
        )}
        {allAttempted && (
          <LessonSummary
            lessonId={data.id}
            sentences={data.sentences}
            missedSentences={missedSentences}
            cards={cards}
            saveFailed={saveFailed}
            retrySave={saveCompletion}
            onBack={onBack}
            missed={missed}
            savedCardIds={savedCardIds}
            addCard={addCard}
            removeCard={removeCard}
            undoRemove={undoRemove}
            {...summaryProps}
          />
        )}
        {/* Only a stored completion is announced; a failed save announces through its Alert. */}
        <VisuallyHidden>
          <Status>{allAttempted && completed && t("Lesson practised.")}</Status>
        </VisuallyHidden>
      </VStack>
    </div>
  );
}
