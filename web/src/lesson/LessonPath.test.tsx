import { afterEach, describe, expect, it, vi } from "vitest";

import type { Lesson } from "../api/lessons";
import { getAllCards, putCard } from "../lib/vocabStore";
import { createCard, State } from "../lib/vocab";
import { click, harnessAct, openLesson, resetApp, submitInput, waitForActions, waitForCondition } from "../test/app";
import { installMediaDevices, installObjectUrlFakes, installSpeechFakes } from "../test/browser";
import { greetingsLesson, userLesson } from "../test/fixtures";

const [first, second] = greetingsLesson.sentences;

const dialogue = {
  ...greetingsLesson,
  sentences: greetingsLesson.sentences.map((sentence, index) => ({ ...sentence, speaker: index % 2 === 0 ? ("A" as const) : ("B" as const) })),
  question: { text: "When will they meet again?", vi: "Khi nào họ gặp lại?", choices: ["Tonight", "Tomorrow", "Next week"], answer: 1 },
  prompt: { text: "How do you greet your friends?", vi: "Bạn chào bạn bè thế nào?" },
} satisfies Lesson;

const steps = (container: HTMLElement) =>
  Array.from(container.querySelectorAll<HTMLElement>('[role="radiogroup"][aria-label="Lesson mode"] [role="radio"]'));
const stepNames = (container: HTMLElement) => steps(container).map((step) => step.textContent?.trim());
const doneSteps = (container: HTMLElement) =>
  steps(container).filter((step) => step.getAttribute("aria-describedby") === "lesson-step-done").map((step) => step.textContent?.trim());
const sentenceCards = async () => (await getAllCards()).filter((card) => card.source.word === "");

function recallInput(container: HTMLElement, sentenceId: string): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>(`#recall-${sentenceId}`);
  if (!input) throw new Error(`recall input for ${sentenceId} not found`);
  return input;
}

describe("lesson path", () => {
  afterEach(async () => {
    await resetApp();
    localStorage.clear();
  });

  it("lists the path in order", async () => {
    const view = await openLesson(dialogue);
    expect(stepNames(view.container)).toEqual(["Listen first", "Dictation", "Fill the blank", "Shadow", "Recall", "Speak"]);
  });

  it("leaves out Recall and Speak for a lesson without Vietnamese or a prompt", async () => {
    const { container } = await openLesson({ ...userLesson, id: greetingsLesson.id });
    expect(stepNames(container)).toEqual(["Listen first", "Dictation", "Fill the blank", "Shadow"]);
  });

  it("plays the whole lesson with the text hidden, then asks the question, then shows the text", async () => {
    const speech = installSpeechFakes();
    const { container } = await openLesson(dialogue);
    await click(container, "Listen first");
    expect(container.textContent).not.toContain(first.text);
    expect(container.textContent).not.toContain(dialogue.question.text);

    await click(container, "Play the lesson");
    expect(container.textContent).toContain("Sentence 1 of 3");
    for (const sentence of dialogue.sentences) {
      expect(speech.spoken.at(-1)?.text).toBe(sentence.text);
      expect(container.textContent).not.toContain(sentence.text);
      await harnessAct(async () => speech.finish());
    }
    expect(speech.spoken).toHaveLength(3);
    expect(container.textContent).toContain(dialogue.question.text);
    expect(container.textContent).not.toContain(first.text);
    expect(doneSteps(container)).toEqual(["Listen first"]);

    await click(container, "Tonight");
    expect(container.textContent).toContain("Not quite — the answer is: Tomorrow");
    expect(Array.from(container.querySelectorAll('ol[aria-label="Transcript"] li p:first-child')).map((line) => line.textContent)).toEqual(
      dialogue.sentences.map((sentence) => sentence.speaker + sentence.text),
    );
    await click(container, "Tomorrow");
    expect(container.textContent).toContain("Correct");
  });

  it("stops the playback on Stop and on leaving the step, without marking it done", async () => {
    const speech = installSpeechFakes();
    const { container } = await openLesson(dialogue);
    await click(container, "Listen first");
    await click(container, "Play the lesson");
    await click(container, "Stop");
    expect(speech.spoken).toHaveLength(1);
    await click(container, "Play the lesson");
    await click(container, "Dictation");
    await harnessAct(async () => speech.finish());
    expect(speech.spoken).toHaveLength(2);
    expect(doneSteps(container)).toEqual([]);
  });

  it("reveals the text after the playback for a lesson without a question", async () => {
    const speech = installSpeechFakes();
    const { container } = await openLesson({ ...userLesson, id: greetingsLesson.id });
    await click(container, "Listen first");
    await click(container, "Play the lesson");
    await harnessAct(async () => speech.finish());
    await harnessAct(async () => speech.finish());
    expect(container.querySelectorAll('ol[aria-label="Transcript"] li')).toHaveLength(2);
  });

  it("recall shows only the Vietnamese and rates the sentence card once per attempt round by the typed match", async () => {
    installSpeechFakes();
    const { container } = await openLesson();
    await click(container, "Recall");
    expect(container.textContent).toContain(first.vi);
    expect(container.textContent).not.toContain(first.text);

    await submitInput(recallInput(container, first.id), "  ");
    expect(await sentenceCards()).toEqual([]);

    await submitInput(recallInput(container, first.id), "good evening how are you today");
    expect(container.textContent).toContain("Not quite: 5 of 6 words matched");
    await waitForCondition(() => container.textContent!.includes("Saved"));
    const [again] = await sentenceCards();
    expect(again).toMatchObject({ front: first.text, back: first.vi, fsrs: { reps: 1, lapses: 0 } });
    expect(container.querySelector(`#recall-${first.id}`)).toBeNull();

    await click(container, "Try again");
    await submitInput(recallInput(container, first.id), "good morning, HOW are you today");
    expect(container.textContent).toContain("Correct: 6 of 6 words");
    await waitForActions(1);
    let cards = await sentenceCards();
    for (let tries = 0; tries < 50 && cards[0].fsrs.reps < 2; tries += 1) {
      await harnessAct(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
      cards = await sentenceCards();
    }
    expect(cards).toHaveLength(1);
    expect(cards[0].fsrs.reps).toBe(2);
  });

  it("recall by reveal asks the learner, counts one answer per round, and never revives a removed card", async () => {
    const removed = createCard({ front: second.text, back: second.vi, source: { lessonId: greetingsLesson.id, sentenceId: second.id, word: "" } }, new Date());
    await putCard({ ...removed, deletedAt: new Date().toISOString() });
    const { container } = await openLesson();
    await click(container, "Recall");
    await click(container, "Show answer");
    expect(container.textContent).toContain(first.text);
    expect(await sentenceCards()).toHaveLength(1);
    await click(container, "I had it");
    expect(container.textContent).toContain("Counted as recalled.");
    await click(container, "Not yet");
    expect(container.textContent).not.toContain("It will come back in review.");
    await waitForCondition(() => container.textContent!.includes("Saved"));
    const live = (await sentenceCards()).find((card) => card.source.sentenceId === first.id)!;
    expect(live.fsrs.reps).toBe(1);
    expect(live.fsrs.state).not.toBe(State.New);

    await click(container, "Show answer");
    await click(container, "Not yet", 1);
    await waitForActions(2);
    const tombstone = (await sentenceCards()).find((card) => card.source.sentenceId === second.id)!;
    expect(tombstone.deletedAt).not.toBeNull();
    expect(tombstone.fsrs.reps).toBe(0);
  });

  it("recall by voice is judged by what the browser heard", async () => {
    class FakeRecognition {
      static instances: FakeRecognition[] = [];
      lang = "";
      continuous = true;
      interimResults = true;
      maxAlternatives = 5;
      onresult: ((event: { results: { transcript: string }[][] }) => void) | null = null;
      onerror: ((event: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      start = vi.fn();
      abort = vi.fn();
      constructor() {
        FakeRecognition.instances.push(this);
      }
    }
    vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
    localStorage.setItem("road-to-english.pronunciationCheck", "on");
    const { container } = await openLesson();
    await click(container, "Recall");
    await click(container, "Say it");
    await harnessAct(async () => {
      FakeRecognition.instances.at(-1)!.onresult?.({ results: [[{ transcript: "Good morning how are you today" }]] });
    });
    expect(container.textContent).toContain("The browser matched 6 of 6 words");
    expect(container.textContent).toContain("It does not judge individual sounds.");
    await waitForCondition(() => container.textContent!.includes("Saved"));
    expect((await sentenceCards())[0].fsrs.reps).toBe(1);
  });

  it("speak freely keeps up to three takes in memory, releases them on Start over and on leaving, and gives no score", async () => {
    const { revokeObjectURL } = installObjectUrlFakes();
    const trackStop = vi.fn();
    installMediaDevices(async () => ({ getTracks: () => [{ stop: trackStop }] }) as unknown as MediaStream);
    class FakeMediaRecorder {
      state = "inactive";
      mimeType = "audio/webm";
      ondataavailable: ((event: BlobEvent) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        this.onstop?.();
      }
    }
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    const { container } = await openLesson(dialogue);
    await click(container, "Speak");
    expect(container.textContent).toContain(dialogue.prompt.text);
    expect(container.textContent).toContain("Nothing is scored.");
    expect(container.textContent).toContain("they are gone when you leave the lesson");

    for (const n of [1, 2, 3]) {
      await click(container, `Record take ${n}`);
      await click(container, "Stop");
      expect(container.querySelectorAll("audio")).toHaveLength(n);
      expect(container.querySelector(`audio[aria-label="Take ${n}"]`)?.getAttribute("src")).toMatch(/^blob:/);
    }
    expect(trackStop).toHaveBeenCalledTimes(3);
    expect(container.querySelectorAll('ol[aria-label="Your takes"] li')).toHaveLength(3);
    expect(doneSteps(container)).toEqual(["Speak"]);
    await waitForActions(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    await click(container, "Start over");
    expect(revokeObjectURL).toHaveBeenCalledTimes(3);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
    await click(container, "Record take 1");
    await click(container, "Stop");
    await click(container, "Shadow");
    expect(revokeObjectURL).toHaveBeenCalledTimes(4);
  });

  it("marks a step done once every sentence was practised in it", async () => {
    installSpeechFakes();
    const { container } = await openLesson();
    await click(container, "Dictation");
    for (const sentence of greetingsLesson.sentences) {
      expect(doneSteps(container)).toEqual([]);
      const input = container.querySelector<HTMLInputElement>(`#dictation-${sentence.id}`)!;
      await submitInput(input, sentence.text);
    }
    expect(doneSteps(container)).toEqual(["Dictation"]);
  });
});
