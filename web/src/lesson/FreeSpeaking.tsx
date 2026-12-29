import { useEffect, useRef, useState } from "react";

import { Button } from "@astryxdesign/core/Button";
import { Text } from "@astryxdesign/core/Text";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import * as stylex from "@stylexjs/stylex";

import type { Prompt } from "../api/lessons";
import { Status } from "../components/feedback";
import { IconLabel } from "../components/icons";
import { sharedStyles } from "../components/styles";
import { registerRecordingAudio, type StopMedia } from "../hooks/usePracticeMedia";
import { recordingSupported, useRecorder } from "../hooks/useRecorder";
import { useT } from "../i18n";

const MAX_TAKES = 3;

const styles = stylex.create({
  takes: {
    display: "flex",
    flexDirection: "column",
    gap: "var(--spacing-2)",
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  take: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "var(--spacing-2)",
  },
  audio: {
    flex: "1 1 12rem",
    minWidth: 0,
    maxWidth: "100%",
  },
});

// One take: its own recorder, so its clip lives until the lesson view closes or the takes start over.
function Take({ n, stopMedia, onReady, onTake }: { n: number; stopMedia: StopMedia; onReady: () => void; onTake: () => void }) {
  const t = useT();
  const recorder = useRecorder(onTake);
  const audioRef = useRef<HTMLAudioElement>(null);
  const recording = recorder.state === "recording";
  const label = recording ? t("Stop") : t("Record take {n}", { n });

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    return registerRecordingAudio(audio);
  }, [recorder.url]);

  useEffect(() => {
    if (recorder.state === "ready") {
      onReady();
    }
  }, [recorder.state]);

  return (
    <li className={stylex.props(styles.take).className}>
      <Button
        label={label}
        children={<IconLabel icon={recording ? "stop" : "record"} tone="speak">{label}</IconLabel>}
        variant="secondary"
        isDisabled={!recordingSupported() || recorder.state === "requesting" || recorder.state === "ready"}
        isLoading={recorder.state === "requesting"}
        // A tooltip makes Astryx use aria-disabled, so the pressed button keeps keyboard focus.
        tooltip={
          recorder.state === "requesting"
            ? t("Starting the microphone…")
            : recorder.state === "ready"
              ? t("This take is recorded")
              : undefined
        }
        onClick={() => {
          if (recording) {
            recorder.stopRecording();
          } else {
            stopMedia();
            void recorder.startRecording();
          }
        }}
      />
      {recorder.url && (
        <audio
          ref={audioRef}
          aria-label={t("Take {n}", { n })}
          controls
          src={recorder.url}
          className={stylex.props(styles.audio).className}
          onPlay={(event) => stopMedia({ keepAudio: event.currentTarget })}
        />
      )}
      <VisuallyHidden>
        <Status>
          {recording && t("Recording.")}
          {recorder.state === "ready" && t("Recording stopped.")}
        </Status>
      </VisuallyHidden>
      <Status>
        {recorder.error && (
          <Text as="p" color="primary" xstyle={sharedStyles.error}>
            {recorder.error}
          </Text>
        )}
      </Status>
    </li>
  );
}

// Speak freely: the learner answers the lesson's personal question aloud, up to three takes, and
// compares them by ear. Nothing is scored or stored.
export function FreeSpeaking({ prompt, stopMedia, onTake }: { prompt: Prompt; stopMedia: StopMedia; onTake: () => void }) {
  const t = useT();
  const [taken, setTaken] = useState(0);
  // Bumped by Start over, which unmounts the takes and so releases their clips.
  const [run, setRun] = useState(0);

  return (
    <VStack gap={3} xstyle={sharedStyles.sentence}>
      <VStack gap={1}>
        <Text as="p" type="reading">
          {prompt.text}
        </Text>
        {prompt.vi && (
          <Text as="p" type="supporting">
            <span lang="vi">{prompt.vi}</span>
          </Text>
        )}
      </VStack>
      <Text as="p" type="supporting">
        {t(
          "Answer aloud in your own words, up to three takes, then play them back and compare. Nothing is scored. Your takes stay in this page's memory only: they are not saved or sent anywhere, and they are gone when you leave the lesson.",
        )}
      </Text>
      {!recordingSupported() && (
        <Text as="p" type="supporting">
          {t("Recording disabled: microphone recording is not supported in this browser.")}
        </Text>
      )}
      <ol aria-label={t("Your takes")} className={stylex.props(styles.takes).className}>
        {Array.from({ length: Math.min(MAX_TAKES, taken + 1) }, (_, index) => (
          <Take
            key={`${run}:${index}`}
            n={index + 1}
            stopMedia={stopMedia}
            onReady={() => setTaken((current) => Math.max(current, index + 1))}
            onTake={onTake}
          />
        ))}
      </ol>
      {taken > 0 && (
        <Button
          label={t("Start over")}
          variant="ghost"
          xstyle={sharedStyles.viewToggle}
          onClick={() => {
            stopMedia();
            setTaken(0);
            setRun((current) => current + 1);
          }}
        />
      )}
    </VStack>
  );
}
