import { afterEach, describe, expect, it, vi } from "vitest";

import type { Lesson } from "../api/lessons";
import { getAllCards, putCard } from "../lib/vocabStore";
import { createCard, State } from "../lib/vocab";
import {
  actionsToday,
  buttonsNamed,
  click,
  harnessAct,
  menuItemsNamed,
  openLesson,
  resetApp,
  submitInput,
  waitForActions,
  waitForCondition,
} from "../test/app";
import * as progressStore from "../lib/progressStore";
import * as recallStore from "../lib/recall";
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
// Lets queued saves and reloads settle.
async function settle() {
  for (let index = 0; index < 5; index += 1) {
    await harnessAct(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  }
}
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

  it("recall shows only the Vietnamese and records an exact typed match at once", async () => {
    installSpeechFakes();
    const { container } = await openLesson();
    await click(container, "Recall");
    expect(container.textContent).toContain(first.vi);
    expect(container.textContent).not.toContain(first.text);
    // No Say it without the pronunciation check, so the label offers typing only.
    expect(container.querySelector(`label[for="recall-${first.id}"]`)?.textContent).toBe("Type it in English");
    expect(buttonsNamed(container, "Say it")).toHaveLength(0);

    await submitInput(recallInput(container, first.id), "  ");
    expect(await sentenceCards()).toEqual([]);

    await submitInput(recallInput(container, first.id), "good morning, HOW are you today");
    expect(container.textContent).toContain("Correct: 6 of 6 words");
    expect(buttonsNamed(container, "My answer also works")).toHaveLength(0);
    await waitForCondition(() => container.textContent!.includes("Saved"));
    expect(await sentenceCards()).toMatchObject([{ front: first.text, back: first.vi, fsrs: { reps: 1, lapses: 0 } }]);
  });

  it("a recall answer that differs is shown against the model and rated only by the learner's choice, once", async () => {
    installSpeechFakes();
    const { container } = await openLesson();
    await click(container, "Recall");

    // Left unjudged: nothing is recorded, by Try again or by leaving the step.
    await submitInput(recallInput(container, first.id), "hello how are you today");
    expect(container.textContent).toContain("Not quite: 4 of 6 words matched");
    expect(container.textContent).toContain(`Reference: ${first.text}`);
    expect(container.textContent).toContain("Another sentence can be right too. Does yours mean the same?");
    await click(container, "Try again");
    await submitInput(recallInput(container, first.id), "hello how are you today");
    await click(container, "Dictation");
    await click(container, "Recall");
    await settle();
    expect(await sentenceCards()).toEqual([]);
    expect(await actionsToday()).toBe(0);

    await submitInput(recallInput(container, first.id), "hello how are you today");
    await click(container, "My answer also works");
    expect(container.textContent).toContain("Counted as recalled.");
    await click(container, "Not yet");
    expect(container.textContent).not.toContain("It will come back in review.");
    await waitForCondition(() => container.textContent!.includes("Saved"));
    await settle();
    expect(await sentenceCards()).toMatchObject([{ front: first.text, fsrs: { reps: 1, lapses: 0 } }]);

    await submitInput(recallInput(container, second.id), "nice to see you");
    await click(container, "Not yet", 1);
    expect(container.textContent).toContain("It will come back in review.");
    await waitForActions(2);
    await settle();
    const cards = await sentenceCards();
    expect(cards.map((card) => [card.source.sentenceId, card.fsrs.reps])).toEqual([
      [first.id, 1],
      [second.id, 1],
    ]);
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
    expect(container.textContent).not.toContain("It will come back in review.");
    expect(container.textContent).toContain("You removed this sentence from review, so it won't come back.");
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
    expect(container.querySelector(`label[for="recall-${first.id}"]`)?.textContent).toBe("Say or type it in English");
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

  it("finishes a step and the lesson without the lines that have no words", async () => {
    installSpeechFakes();
    const { container } = await openLesson({
      ...greetingsLesson,
      sentences: [{ ...first, id: "s1", text: "♪♪" }, { ...first, id: "s2", text: "Good morning." }],
    });
    await click(container, "Fill the blank");
    expect(container.textContent).not.toContain("Lesson practised");
    await submitInput(container.querySelector<HTMLInputElement>("#blank-s2")!, "morning");
    expect(doneSteps(container)).toEqual(["Fill the blank"]);
    expect(container.textContent).toContain("Lesson practised");
    await waitForCondition(() => container.textContent!.includes("Practised"));
    expect([...(await progressStore.readProgressSnapshot("2026-01-01")).completedLessons]).toEqual([greetingsLesson.id]);
  });

  it("suggests Listen first in a lesson not yet practised, one press away", async () => {
    installSpeechFakes();
    const { container } = await openLesson(dialogue);
    expect(steps(container).find((step) => step.getAttribute("aria-checked") === "true")?.textContent?.trim()).toBe("Shadow");
    await click(container, "Start by hearing the whole lesson");
    const listen = steps(container)[0];
    expect(listen.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(listen);
    expect(buttonsNamed(container, "Play the lesson")).toHaveLength(1);
    expect(buttonsNamed(container, "Start by hearing the whole lesson")).toHaveLength(0);
    await click(container, "Shadow");
    expect(buttonsNamed(container, "Start by hearing the whole lesson")).toHaveLength(1);
  });

  it("does not suggest Listen first in a lesson already practised", async () => {
    await progressStore.markLessonComplete(greetingsLesson.id);
    const { container } = await openLesson(dialogue);
    await waitForCondition(() => buttonsNamed(container, "Start by hearing the whole lesson").length === 0);
    expect(container.textContent).toContain("Practised");
  });

  it("offers one button to the next available step once a step is done, and moves focus to that step", async () => {
    const speech = installSpeechFakes();
    const { container } = await openLesson({ ...userLesson, id: greetingsLesson.id });
    await click(container, "Listen first");
    await click(container, "Play the lesson");
    expect(container.textContent).not.toContain("Continue to");
    await harnessAct(async () => speech.finish());
    await harnessAct(async () => speech.finish());
    await click(container, "Continue to Dictation");
    const dictation = steps(container)[1];
    expect(dictation.getAttribute("aria-checked")).toBe("true");
    expect(document.activeElement).toBe(dictation);
    expect(container.textContent).not.toContain("Continue to");

    // Shadow is the last step of a lesson without Vietnamese or a prompt.
    await click(container, "Listen first");
    expect(buttonsNamed(container, "Continue to Dictation")).toHaveLength(1);
    await click(container, "Shadow");
    expect(container.textContent).not.toContain("Continue to");
  });

  // A scripted recognizer: each Say it adds an instance the test settles by hand.
  function installRecognition() {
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
    return {
      instances: FakeRecognition.instances,
      hear: (transcript: string) => harnessAct(async () => FakeRecognition.instances.at(-1)!.onresult?.({ results: [[{ transcript }]] })),
    };
  }

  it("recall takes I am for I'm when it is said, and not when it is typed", async () => {
    const recognition = installRecognition();
    const contracted = { ...first, text: "I'm fine, okay?" };
    const { container } = await openLesson({ ...dialogue, sentences: [contracted, second] });
    await click(container, "Recall");

    await submitInput(recallInput(container, first.id), "I am fine ok");
    expect(container.textContent).toContain("Not quite: 1 of 3 words matched");
    expect(buttonsNamed(container, "My answer also works")).toHaveLength(1);

    await click(container, "Try again");
    await click(container, "Say it");
    await recognition.hear("I am fine ok");
    expect(container.textContent).toContain("What the browser heard: I am fine ok");
    expect(container.textContent).toContain("The browser matched 3 of 3 words");
    expect(Array.from(container.querySelectorAll('[data-feedback="correct-word"]'), (word) => word.textContent)).toEqual(["I'm", "fine", "okay"]);
    expect(buttonsNamed(container, "My answer also works")).toHaveLength(0);
  });

  it("stops Say it when the round ends another way, so a late transcript never counts", async () => {
    const record = vi.spyOn(recallStore, "recordRecall");
    const recognition = installRecognition();
    const { container } = await openLesson();
    await click(container, "Recall");

    // A typed Check while listening: the typed answer is the round's one record.
    await click(container, "Say it");
    await submitInput(recallInput(container, first.id), first.text);
    expect(recognition.instances.at(-1)!.abort).toHaveBeenCalled();
    await recognition.hear("something else entirely");
    expect(container.textContent).toContain("Correct: 6 of 6 words");
    expect(container.textContent).not.toContain("What the browser heard");
    expect(record).toHaveBeenCalledTimes(1);

    // Try again starts a clean round; Show answer while listening ends the listening too.
    await click(container, "Try again");
    await click(container, "Say it");
    await click(container, "Show answer");
    expect(recognition.instances.at(-1)!.abort).toHaveBeenCalled();
    await recognition.hear(first.text);
    expect(container.textContent).not.toContain("What the browser heard");
    expect(buttonsNamed(container, "I had it")).toHaveLength(1);
    await click(container, "Try again");
    await recognition.hear(first.text);
    expect(recallInput(container, first.id).value).toBe("");
    expect(buttonsNamed(container, "Listening…")).toHaveLength(0);

    // Leaving the step while listening.
    await click(container, "Say it");
    await click(container, "Dictation");
    expect(recognition.instances.at(-1)!.abort).toHaveBeenCalled();
    await recognition.hear(first.text);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it("retries a failed save of a missed sentence when it is missed again in the same visit", async () => {
    installSpeechFakes();
    const queue = vi.spyOn(recallStore, "queueMissed").mockRejectedValueOnce(new Error("storage failed"));
    const { container } = await openLesson();
    await click(container, "Dictation");
    const input = container.querySelector<HTMLInputElement>(`#dictation-${first.id}`)!;
    await submitInput(input, "good evening");
    await waitForCondition(() => container.textContent!.includes("Couldn't add a missed sentence to review."));
    expect(await sentenceCards()).toEqual([]);

    await click(container, "Try again");
    await submitInput(input, "good evening");
    await waitForCondition(() => !container.textContent!.includes("Couldn't add a missed sentence to review."));
    expect(queue).toHaveBeenCalledTimes(2);
    expect((await sentenceCards()).map((card) => card.source.sentenceId)).toEqual([first.id]);

    // Once saved, a further miss does not queue it again.
    await click(container, "Try again");
    await submitInput(input, "good evening");
    await settle();
    expect(queue).toHaveBeenCalledTimes(2);
  });

  it("keeps its place in Listen first when the speed changes", async () => {
    const speech = installSpeechFakes();
    const { container } = await openLesson();
    await click(container, "Listen first");
    await click(container, "Play the lesson");
    await harnessAct(async () => speech.finish());
    expect(speech.spoken.at(-1)).toMatchObject({ text: second.text, rate: 0.5 });

    await click(container, "Display");
    await harnessAct(async () => menuItemsNamed(container, "0.5x")[0]!.click());
    expect(speech.spoken.at(-1)).toMatchObject({ text: second.text, rate: 0.25 });
    expect(container.textContent).toContain("Sentence 2 of 3");
    await harnessAct(async () => speech.finish());
    expect(speech.spoken.at(-1)).toMatchObject({ text: greetingsLesson.sentences[2].text, rate: 0.25 });
    await harnessAct(async () => speech.finish());

    // A new playback starts from the first sentence again.
    await click(container, "Play again");
    expect(speech.spoken.at(-1)?.text).toBe(first.text);
  });
});
