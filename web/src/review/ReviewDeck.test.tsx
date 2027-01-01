import { afterEach, describe, expect, it, vi } from "vitest";

import { todayKey } from "../lib/progress";
import { recordPractice } from "../lib/progressStore";
import * as vocab from "../lib/vocab";
import { createCard, Rating, State, type VocabCard } from "../lib/vocab";
import * as vocabStore from "../lib/vocabStore";
import { getAllCards, putCard } from "../lib/vocabStore";
import * as progressStore from "../lib/progressStore";
import {
  actionsToday,
  buttonsNamed,
  click,
  harnessAct,
  hasText,
  isDisabled,
  renderApp,
  resetApp,
  waitForCondition,
} from "../test/app";
import { installSpeechFakes, removeBrowserGlobals } from "../test/browser";
import { deferred } from "../test/fixtures";

// Due 1 ms apart, in the order given.
async function openReview(...fronts: string[]) {
  const start = Date.now() - 1_000;
  for (const [index, front] of fronts.entries()) {
    await putCard(
      createCard({ front, back: `${front} back`, source: { lessonId: "l", sentenceId: front, word: "" } }, new Date(start + index)),
    );
  }
  const view = await renderApp();
  await click(view.container, "Review");
  await waitForCondition(() => buttonsNamed(view.container, "Show answer").length === 1);
  return view;
}

const prompt = (container: HTMLElement) => container.querySelector<HTMLElement>("p[tabindex='-1']")!;

async function wordBoundary(speech: ReturnType<typeof installSpeechFakes>, utterance: number, charIndex: number) {
  await harnessAct(async () => {
    speech.spoken[utterance]?.onboundary?.({ name: "word", charIndex });
  });
}

// Dispatches a keydown on the focused element, as a key press inside the card would.
async function press(key: string, init: KeyboardEventInit = {}, target: Element | null = document.activeElement) {
  await harnessAct(async () => {
    target?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  });
}

async function focusPrompt(container: HTMLElement) {
  await harnessAct(async () => {
    prompt(container).focus();
  });
}

// A rating has settled once focus is back on the prompt, which it moves to after the save and the practice write.
const settledOn = (container: HTMLElement, text: string) => () =>
  hasText(container, text)() && document.activeElement === prompt(container);

// Clicks a rating once a previous rating's save has finished and re-enabled it.
async function rate(container: HTMLElement, grade: string) {
  await waitForCondition(() => buttonsNamed(container, grade).length > 0 && !isDisabled(buttonsNamed(container, grade)[0]));
  await click(container, grade);
}

// The key hints drawn beside a button.
const kbdKeys = (button: HTMLElement | undefined) =>
  Array.from(button?.parentElement?.querySelectorAll("kbd") ?? []).map((kbd) => kbd.textContent);

const repsOf = async (front: string) => (await getAllCards()).find((card: VocabCard) => card.front === front)?.fsrs.reps;

describe("ReviewDeck", () => {
  afterEach(async () => {
    await resetApp();
    vi.useRealTimers();
  });

  it("shows the no-cards empty state and Go to library switches the view", async () => {
    const { container } = await renderApp();
    await click(container, "Review");
    await waitForCondition(
      hasText(container, "Nothing to review yet. Save a sentence or a word from a lesson to build your deck."),
    );
    await click(container, "Go to library");
    expect(container.querySelector("h1")?.textContent).toBe("Lesson library");
    await waitForCondition(hasText(container, "Greetings & Basics"));
  });

  it("shows All caught up when cards exist but none are due", async () => {
    const card = createCard({ front: "f", back: "b", source: { lessonId: "l", sentenceId: "s", word: "" } }, new Date());
    await putCard({ ...card, fsrs: { ...card.fsrs, due: new Date(Date.now() + 86_400_000), state: State.Review } });
    const { container } = await renderApp();
    await click(container, "Review");
    await waitForCondition(hasText(container, "All caught up. Come back later for your next review."));
    const line = Array.from(container.querySelectorAll("p")).find((p) => p.textContent?.startsWith("All caught up"));
    expect(line?.tabIndex).toBe(-1);
    expect(buttonsNamed(container, "Go to library")).toHaveLength(1);
    expect(container.textContent).not.toContain("Reviewed");
    expect(container.textContent).not.toContain("Rated Again");
  });

  it("says how many new cards the daily cap hides", async () => {
    for (let index = 0; index < 3; index += 1) {
      await putCard(
        createCard({ front: `f${index}`, back: "b", source: { lessonId: "l", sentenceId: `s${index}`, word: "" } }, new Date()),
      );
    }
    for (let index = 0; index < 20; index += 1) {
      await recordPractice(todayKey(new Date()), { newCard: true });
    }
    const { container } = await renderApp();
    await click(container, "Review");
    await waitForCondition(hasText(container, "Daily limit of 20 new cards reached. 3 new cards are waiting."));
    expect(container.textContent).toContain("0 due");
  });

  it("keeps the open card at midnight, when the new day's cards join the deck", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: new Date(2026, 0, 5, 23, 59, 30) });
    try {
      for (let count = 0; count < vocab.NEW_CARDS_PER_DAY; count += 1) {
        await recordPractice(todayKey(new Date()), { newCard: true });
      }
      const make = (front: string, due: number) =>
        createCard({ front, back: `${front} back`, source: { lessonId: "l", sentenceId: front, word: "" } }, new Date(due));
      await putCard(make("tomorrow's", Date.now() - 120_000));
      const open = make("open", Date.now() - 60_000);
      await putCard({ ...open, fsrs: { ...open.fsrs, state: State.Learning } });
      const { container } = await renderApp();
      await click(container, "Review");
      await waitForCondition(() => buttonsNamed(container, "Show answer").length === 1);
      await click(container, "Show answer");
      expect(container.textContent).toContain("open back");
      await harnessAct(async () => {
        vi.advanceTimersByTime(60_000);
      });
      expect(container.textContent).toContain("open back");
      await rate(container, "Good");
      await waitForCondition(settledOn(container, "tomorrow's"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows each grade's next interval, named after the grade word, with its key hint", async () => {
    const { container } = await openReview("one");
    expect(kbdKeys(buttonsNamed(container, "Show answer")[0])).toEqual(["SPACE"]);
    await click(container, "Show answer");

    const expected = { Again: ["1 min", "1"], Hard: ["6 min", "2"], Good: ["10 min", "3"], Easy: ["8 d", "4"] };
    for (const [grade, [interval, key]] of Object.entries(expected)) {
      const button = buttonsNamed(container, grade)[0]!;
      const description = document.getElementById(button.getAttribute("aria-describedby") ?? "");
      expect(description?.textContent).toBe(interval);
      expect(button.getAttribute("aria-keyshortcuts")).toBe(key);
      expect(kbdKeys(button)).toEqual([key]);
    }
  });

  it("refreshes the intervals each minute while the answer is shown, and stops on rating and on leaving", async () => {
    const { container } = await openReview("one", "two");
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const due = new Date(Date.now() + 10 * 60_000);
    vi.spyOn(vocab, "previewIntervals").mockReturnValue({
      [Rating.Again]: due,
      [Rating.Hard]: due,
      [Rating.Good]: due,
      [Rating.Easy]: due,
    });
    const idle = vi.getTimerCount();
    const againInterval = () =>
      document.getElementById(buttonsNamed(container, "Again")[0]!.getAttribute("aria-describedby") ?? "")?.textContent;

    await click(container, "Show answer");
    expect(againInterval()).toBe("10 min");
    expect(vi.getTimerCount()).toBe(idle + 1);
    await harnessAct(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(againInterval()).toBe("9 min");

    await rate(container, "Good");
    await waitForCondition(() => buttonsNamed(container, "Show answer").length === 1);
    expect(vi.getTimerCount()).toBe(idle);

    await click(container, "Show answer");
    expect(vi.getTimerCount()).toBe(idle + 1);
    await click(container, "Library");
    expect(vi.getTimerCount()).toBe(idle);
  });

  it("reveals with Space or Enter and rates with 1-4 only while focus is in the card", async () => {
    const { container } = await openReview("one", "two", "three");

    await press(" ", {}, document.body);
    expect(buttonsNamed(container, "Show answer")).toHaveLength(1);

    await focusPrompt(container);
    await press("3");
    expect(buttonsNamed(container, "Good")).toHaveLength(0);
    await press(" ", { ctrlKey: true });
    await press(" ", { shiftKey: true });
    expect(buttonsNamed(container, "Show answer")).toHaveLength(1);
    await press(" ", {}, buttonsNamed(container, "Show answer")[0]!);
    expect(buttonsNamed(container, "Show answer")).toHaveLength(1);

    await press(" ");
    expect(buttonsNamed(container, "Good")).toHaveLength(1);
    expect(document.activeElement?.textContent).toBe("one back");

    await press("3", { altKey: true });
    await press("3", { metaKey: true });
    await press("3", { repeat: true });
    expect(await repsOf("one")).toBe(0);

    await press("3");
    await waitForCondition(settledOn(container, "two"));
    expect(await repsOf("one")).toBe(1);
    expect(document.activeElement).toBe(prompt(container));
    expect(buttonsNamed(container, "Show answer")).toHaveLength(1);

    await press("Enter");
    expect(buttonsNamed(container, "Easy")).toHaveLength(1);
    await press("4");
    await waitForCondition(settledOn(container, "three"));
    expect(await repsOf("two")).toBe(1);
  });

  it("rates and replays with a card button focused, but leaves Space and Enter to the button", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("one", "two");
    const saveReview = vi.spyOn(vocabStore, "saveReview");

    const listen = buttonsNamed(container, "Listen")[0]!;
    await harnessAct(async () => {
      listen.focus();
    });
    await press("r");
    expect(speech.spoken.map((utterance) => utterance.text)).toEqual(["one"]);
    await press(" ");
    await press("Enter");
    expect(buttonsNamed(container, "Show answer")).toHaveLength(1);

    await click(container, "Show answer");
    const good = buttonsNamed(container, "Good")[0]!;
    await harnessAct(async () => {
      good.focus();
    });
    await press("1");
    await waitForCondition(settledOn(container, "two"));
    expect(saveReview).toHaveBeenCalledTimes(1);
    expect(saveReview.mock.calls[0]?.[1]).toBe(Rating.Again);
    expect(await repsOf("one")).toBe(1);
  });

  it("ignores rating keys and hides their hints while a rating is in flight", async () => {
    const { container } = await openReview("one", "two");
    const gate = deferred<void>();
    const saveReview = vocabStore.saveReview;
    const spy = vi.spyOn(vocabStore, "saveReview").mockImplementationOnce(async (...args) => {
      await gate.promise;
      return saveReview(...args);
    });
    await focusPrompt(container);
    await press(" ");
    await press("1");
    await press("2");
    expect(spy).toHaveBeenCalledTimes(1);
    expect(isDisabled(buttonsNamed(container, "Again")[0])).toBe(true);
    expect(kbdKeys(buttonsNamed(container, "Again")[0])).toEqual([]);
    expect(kbdKeys(buttonsNamed(container, "Easy")[0])).toEqual([]);

    await harnessAct(async () => {
      gate.resolve();
    });
    await waitForCondition(settledOn(container, "two"));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("recaps the saved ratings per grade and the cards rated Again, and not a failed or stale rating", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("one", "two", "three");

    await click(container, "Show answer");
    await rate(container, "Good");
    await waitForCondition(settledOn(container, "two"));

    await click(container, "Show answer");
    vi.spyOn(vocabStore, "saveReview").mockRejectedValueOnce(new Error("quota"));
    await rate(container, "Hard");
    await waitForCondition(settledOn(container, "Couldn't save. Try again."));
    await rate(container, "Again");
    await waitForCondition(settledOn(container, "three"));

    await click(container, "Show answer");
    const [stored] = (await getAllCards()).filter((card) => card.front === "three");
    await putCard({ ...stored!, updatedAt: new Date(Date.now() + 1_000).toISOString() });
    await rate(container, "Easy");
    await waitForCondition(settledOn(container, "This card changed on another device."));
    await click(container, "Show answer");
    await rate(container, "Easy");

    await waitForCondition(settledOn(container, "Reviewed"));
    const line = prompt(container);
    expect(document.activeElement).toBe(line);
    expect(line.textContent).toBe("Reviewed 3 cards: 1 Again, 1 Good, 1 Easy. All caught up. Next card in 1 min.");
    const breakdown = container.querySelector('ul[aria-label="Session rating breakdown"]');
    expect(Array.from(breakdown?.querySelectorAll("li") ?? []).map((item) => item.textContent)).toEqual([
      "Again 1", "Hard 0", "Good 1", "Easy 1",
    ]);
    expect(breakdown?.closest('[role="status"]')).toBeNull();

    const list = Array.from(container.querySelectorAll("ul")).find((item) =>
      document.getElementById(item.getAttribute("aria-labelledby") ?? "")?.textContent === "Rated Again",
    );
    expect(document.getElementById(list?.getAttribute("aria-labelledby") ?? "")?.textContent).toBe("Rated Again");
    expect(Array.from(list?.querySelectorAll("li") ?? []).map((item) => item.textContent)).toEqual(["twoListen"]);

    const listen = buttonsNamed(container, "Listen")[0]!;
    expect(listen.getAttribute("aria-label")).toBe("Listen to two");
    await click(container, "Listen");
    expect(speech.spoken.at(-1)?.text).toBe("two");
  });

  it("lists a card rated Again twice once", async () => {
    const { container } = await openReview("one");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], shouldAdvanceTime: true });
    await click(container, "Show answer");
    await rate(container, "Again");
    await waitForCondition(settledOn(container, "Reviewed 1 card: 1 Again. All caught up. Next card in 1 min."));
    await harnessAct(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await waitForCondition(() => buttonsNamed(container, "Show answer").length === 1);
    await click(container, "Show answer");
    await rate(container, "Again");

    await waitForCondition(hasText(container, "Reviewed 2 cards: 2 Again."));
    const againList = Array.from(container.querySelectorAll("ul")).find((item) =>
      document.getElementById(item.getAttribute("aria-labelledby") ?? "")?.textContent === "Rated Again",
    );
    expect(Array.from(againList?.querySelectorAll("li") ?? []).map((item) => item.textContent)).toEqual(["one"]);
    expect(buttonsNamed(container, "Listen")).toHaveLength(0);
  });

  it("drops the recap on leaving the review view", async () => {
    const { container } = await openReview("one");
    await click(container, "Show answer");
    await rate(container, "Good");
    await waitForCondition(hasText(container, "Reviewed 1 card: 1 Good. All caught up."));
    expect(container.querySelector('ul[aria-label="Session rating breakdown"]')).not.toBeNull();
    expect(container.textContent).not.toContain("Rated Again");

    await click(container, "Library");
    await click(container, "Review");
    await waitForCondition(hasText(container, "All caught up."));
    expect(container.textContent).not.toContain("Reviewed");
  });

  it("highlights exactly the word at each boundary and ignores spaces and punctuation", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("hello, world!");

    await click(container, "Listen");
    await wordBoundary(speech, 0, 1);
    expect(Array.from(container.querySelectorAll('[aria-current="true"]')).map((word) => word.textContent)).toEqual(["hello"]);
    await wordBoundary(speech, 0, 7);
    expect(Array.from(container.querySelectorAll('[aria-current="true"]')).map((word) => word.textContent)).toEqual(["world"]);
    await wordBoundary(speech, 0, 5);
    await wordBoundary(speech, 0, 6);
    await wordBoundary(speech, 0, 12);
    expect(container.querySelectorAll('[aria-current="true"]')).toHaveLength(0);
    expect(prompt(container).textContent).toBe("hello, world!");
  });

  it("clears spoken words on end and error, and ignores a superseded utterance", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("alpha");

    await click(container, "Listen");
    await wordBoundary(speech, 0, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");
    await harnessAct(async () => speech.finish());
    expect(container.querySelector('[aria-current="true"]')).toBeNull();

    await click(container, "Listen");
    await wordBoundary(speech, 1, 0);
    await harnessAct(async () => speech.spoken[1]?.onerror?.({ error: "failed" }));
    expect(container.querySelector('[aria-current="true"]')).toBeNull();

    await click(container, "Listen");
    await wordBoundary(speech, 2, 0);
    await click(container, "Listen");
    await wordBoundary(speech, 2, 0);
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    await wordBoundary(speech, 3, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");
  });

  it("clears the spoken word on rating, next card and unmount", async () => {
    const speech = installSpeechFakes();
    const { container, unmount } = await openReview("alpha", "bravo", "charlie");

    await click(container, "Listen");
    await wordBoundary(speech, 0, 0);
    await click(container, "Show answer");
    await wordBoundary(speech, 0, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");
    await click(container, "Good");
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    await waitForCondition(settledOn(container, "bravo"));
    expect(container.querySelector('[aria-current="true"]')).toBeNull();

    await click(container, "Listen");
    await wordBoundary(speech, 1, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("bravo");
    await unmount();
  });

  it("keeps Listen and R boundaries hidden until Show answer, then highlights the same utterance", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("alpha", "bravo");

    await click(container, "Listen first");
    expect(prompt(container).textContent).toBe("Listen and recall the card.");
    await click(container, "Listen");
    await wordBoundary(speech, 1, 0);
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    expect(prompt(container).textContent).toBe("Listen and recall the card.");
    expect(container.textContent).not.toContain("alpha");
    await click(container, "Show answer");
    await wordBoundary(speech, 1, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");

    await rate(container, "Good");
    await waitForCondition(settledOn(container, "Listen and recall the card."));
    await focusPrompt(container);
    await press("r");
    await wordBoundary(speech, 3, 0);
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    expect(prompt(container).textContent).toBe("Listen and recall the card.");
    await click(container, "Show answer");
    await wordBoundary(speech, 3, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("bravo");
  });

  it("does not carry a spoken mark to a replacement card turn without a rating", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("original");

    await click(container, "Listen");
    await wordBoundary(speech, 0, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("original");

    const [stored] = await getAllCards();
    await putCard({ ...stored!, front: "replacement", updatedAt: new Date(Date.now() + 1_000).toISOString() });
    await harnessAct(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitForCondition(hasText(container, "replacement"));
    expect(prompt(container).textContent).toBe("replacement");
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    expect(prompt(container).textContent).toBe("replacement");
  });

  it("keeps the spoken mark cleared after a rating save fails", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("alpha");
    vi.spyOn(vocabStore, "saveReview").mockRejectedValueOnce(new Error("quota"));

    await click(container, "Listen");
    await wordBoundary(speech, 0, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");
    await click(container, "Show answer");
    await wordBoundary(speech, 0, 0);
    await click(container, "Again");
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    await waitForCondition(settledOn(container, "Couldn't save. Try again."));
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
  });

  it("maps UTF-16 charIndex after non-ASCII text to the correct word", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("café 😀 later");

    await click(container, "Listen");
    await wordBoundary(speech, 0, 6);
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    await wordBoundary(speech, 0, 7);
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
    await wordBoundary(speech, 0, 8);
    expect(Array.from(container.querySelectorAll('[aria-current="true"]')).map((word) => word.textContent)).toEqual(["later"]);
    expect(prompt(container).textContent).toBe("café 😀 later");
  });

  it("clears the mark when Listen first auto-speech supersedes a marked Listen", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("alpha");

    await click(container, "Listen");
    await wordBoundary(speech, 0, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");

    await click(container, "Listen first");
    expect(speech.spoken.map((utterance) => utterance.text)).toEqual(["alpha", "alpha"]);
    await click(container, "Listen first");
    expect(prompt(container).textContent).toBe("alpha");
    expect(container.querySelector('[aria-current="true"]')).toBeNull();
  });

  it("handles engines without boundaries and highlights when boundaries resume", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("alpha");

    await click(container, "Listen");
    expect(speech.spoken.map((utterance) => utterance.text)).toEqual(["alpha"]);
    expect(container.querySelector('[aria-current="true"]')).toBeNull();

    await click(container, "Listen");
    await wordBoundary(speech, 1, 0);
    expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");
  });

  it("highlights a Rated Again recap item's own spoken word", async () => {
    const speech = installSpeechFakes();
    const { container } = await openReview("alpha", "bravo");

    await click(container, "Show answer");
    await rate(container, "Again");
    await waitForCondition(settledOn(container, "bravo"));
    await click(container, "Show answer");
    await rate(container, "Again");
    await waitForCondition(hasText(container, "Rated Again"));

    const list = Array.from(container.querySelectorAll("ul")).find((item) =>
      document.getElementById(item.getAttribute("aria-labelledby") ?? "")?.textContent === "Rated Again",
    )!;
    const items = Array.from(list.querySelectorAll("li"));
    await click(items[0]!, "Listen");
    await wordBoundary(speech, 0, 1);
    expect(items[0]?.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");
    expect(items[1]?.querySelector('[aria-current="true"]')).toBeNull();
  });

  it("speaks the card front on Listen or R, and stops on rating, on the next card and on unmount", async () => {
    const speech = installSpeechFakes();
    const { container, unmount } = await openReview("one", "two");

    expect(kbdKeys(buttonsNamed(container, "Listen")[0])).toEqual(["R"]);
    await click(container, "Listen");
    expect(speech.spoken.map((utterance) => [utterance.text, (utterance as unknown as { lang: string }).lang])).toEqual([
      ["one", "en-US"],
    ]);
    await focusPrompt(container);
    await press("r");
    await press("R", { shiftKey: true });
    expect(speech.spoken.map((utterance) => utterance.text)).toEqual(["one", "one"]);

    await click(container, "Show answer");
    speech.cancel.mockClear();
    await rate(container, "Good");
    await waitForCondition(settledOn(container, "two"));
    expect(speech.cancel).toHaveBeenCalled();

    await click(container, "Listen");
    speech.cancel.mockClear();
    await unmount();
    expect(speech.cancel).toHaveBeenCalled();
  });

  it("has no Listen button or R hint without speech synthesis", async () => {
    removeBrowserGlobals();
    const { container } = await openReview("one");
    expect(buttonsNamed(container, "Listen")).toHaveLength(0);
    await focusPrompt(container);
    await press("r");
    await click(container, "Show answer");
    await rate(container, "Again");
    await waitForCondition(hasText(container, "Rated Again"));
    expect(buttonsNamed(container, "Listen")).toHaveLength(0);
  });

  it("renders a sentence card's Vietnamese in Vietnamese and a user lesson's notes as they are", async () => {
    await putCard(
      createCard(
        vocab.sentenceCard("greetings-basics", { id: "s1", text: "I like tea.", vi: "Tôi thích trà.", notes: "like + noun" }),
        new Date(Date.now() - 1_000),
      ),
    );
    await putCard(createCard(vocab.sentenceCard("user-1", { id: "s1", text: "Hi.", vi: "", notes: "a greeting" }), new Date()));
    const { container } = await renderApp();
    await click(container, "Review");
    await waitForCondition(() => buttonsNamed(container, "Show answer").length === 1);

    await click(container, "Show answer");
    const answer = () => document.activeElement as HTMLElement;
    expect(answer().textContent).toBe("Tôi thích trà. — like + noun");
    expect(Array.from(answer().querySelectorAll("[lang]")).map((span) => [span.getAttribute("lang"), span.textContent])).toEqual([
      ["vi", "Tôi thích trà."],
      ["en", " — like + noun"],
    ]);

    await rate(container, "Good");
    await waitForCondition(settledOn(container, "Hi."));
    await click(container, "Show answer");
    expect(answer().textContent).toBe("a greeting");
    expect(answer().querySelector("[lang]")).toBeNull();
  });

  it.each(["user-1", "legacy-library"])("keeps English first in Review without a Vietnamese translation (%s)", async (id) => {
    const input = vocab.sentenceCard(id, { id: "one", text: "Good morning!", vi: "", notes: "Greeting" });
    const old = new Date("2020-01-01");
    await putCard(vocab.reviewCard(createCard(input, old), Rating.Easy, old));
    const { container } = await openReview();
    expect(prompt(container).textContent).toBe("Good morning!");
    await click(container, "Show answer");
    expect(document.activeElement?.textContent).toBe("Greeting");
  });

  describe("Listen first", () => {
    const LISTEN_FIRST_KEY = "road-to-english.listenFirst";
    const toggle = (container: HTMLElement) => buttonsNamed(container, "Listen first")[0]!;

    it("hides the front until Show answer, speaks each new card once, and replays on Listen and R", async () => {
      const speech = installSpeechFakes();
      const { container } = await openReview("alpha", "bravo");
      expect(toggle(container).getAttribute("aria-pressed")).toBe("false");
      expect(speech.spoken).toHaveLength(0);

      await click(container, "Listen first");
      expect(toggle(container).getAttribute("aria-pressed")).toBe("true");
      expect(localStorage.getItem(LISTEN_FIRST_KEY)).toBe("on");
      expect(prompt(container).textContent).toBe("Listen and recall the card.");
      expect(container.textContent).not.toContain("alpha");
      expect(speech.spoken.map((utterance) => utterance.text)).toEqual(["alpha"]);

      await click(container, "Listen");
      await focusPrompt(container);
      await press("r");
      expect(speech.spoken.map((utterance) => utterance.text)).toEqual(["alpha", "alpha", "alpha"]);
      expect(container.textContent).not.toContain("alpha");

      await press(" ");
      expect(prompt(container).textContent).toBe("alpha");
      expect(document.activeElement?.textContent).toBe("alpha back");
      expect(speech.spoken).toHaveLength(3);

      await rate(container, "Good");
      await waitForCondition(settledOn(container, "Listen and recall the card."));
      expect(container.textContent).not.toContain("bravo");
      expect(speech.spoken.map((utterance) => utterance.text)).toEqual(["alpha", "alpha", "alpha", "bravo"]);
      expect(document.activeElement).toBe(prompt(container));

      await click(container, "Listen first");
      expect(localStorage.getItem(LISTEN_FIRST_KEY)).toBeNull();
      expect(prompt(container).textContent).toBe("bravo");
      expect(speech.spoken).toHaveLength(4);
    });

    it("keeps the preference across remounts", async () => {
      const speech = installSpeechFakes();
      const first = await openReview("alpha");
      await click(first.container, "Listen first");
      await first.unmount();

      const { container } = await renderApp();
      await click(container, "Review");
      await waitForCondition(() => buttonsNamed(container, "Show answer").length === 1);
      expect(toggle(container).getAttribute("aria-pressed")).toBe("true");
      expect(prompt(container).textContent).toBe("Listen and recall the card.");
      expect(speech.spoken.at(-1)?.text).toBe("alpha");
    });

    it("is disabled with the reason, and cards show their text, without speech synthesis", async () => {
      removeBrowserGlobals();
      localStorage.setItem(LISTEN_FIRST_KEY, "on");
      const { container } = await openReview("alpha");
      expect(isDisabled(toggle(container))).toBe(true);
      expect(toggle(container).getAttribute("aria-pressed")).toBe("false");
      expect(container.textContent).toContain("Listen first disabled: speech synthesis is not supported in this browser.");
      expect(prompt(container).textContent).toBe("alpha");
    });
  });

  describe("Say it", () => {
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

    function consent({ on = true, supported = true } = {}) {
      if (on) localStorage.setItem("road-to-english.pronunciationCheck", "on");
      FakeRecognition.instances = [];
      if (supported) vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
    }

    async function hear(transcript: string) {
      await harnessAct(async () => {
        const recognition = FakeRecognition.instances.at(-1)!;
        recognition.onresult?.({ results: [[{ transcript }]] });
        recognition.onend?.();
      });
    }

    it("asks for English without speech or transcript hints until reveal", async () => {
      consent();
      const speech = installSpeechFakes();
      localStorage.setItem("road-to-english.listenFirst", "on");
      const input = vocab.sentenceCard("lesson", { id: "one", text: "Good morning!", vi: "Chào buổi sáng!", notes: "Greeting" });
      const old = new Date("2020-01-01");
      await putCard(vocab.reviewCard(createCard(input, old), Rating.Easy, old));
      const { container } = await openReview();
      expect(prompt(container).textContent).toBe("Chào buổi sáng!");
      expect(isDisabled(buttonsNamed(container, "Listen first")[0])).toBe(true);
      expect(buttonsNamed(container, "Listen")).toHaveLength(0);
      await focusPrompt(container);
      await press("r");
      await click(container, "Say it");
      await hear("Good morning!");
      expect(container.textContent).not.toContain("morning");
      expect(container.textContent).not.toContain("Greeting");
      expect(speech.spoken).toHaveLength(0);
      await focusPrompt(container);
      await press("Enter");
      expect(document.activeElement?.textContent).toContain("Good morning! — Greeting");
      await press("r");
      expect(speech.spoken.at(-1)?.text).toBe("Good morning!");
    });

    it("blanks the answer in both languages when a word is shared", async () => {
      const input = vocab.wordCard("lesson", { id: "one", text: "Taxi or bus?", vi: "Taxi hay xe buýt?" }, "taxi");
      const old = new Date("2020-01-01");
      await putCard(vocab.reviewCard(createCard(input, old), Rating.Easy, old));
      const { container } = await openReview();
      expect(prompt(container).textContent).toContain("____ hay xe buýt?");
      expect(prompt(container).textContent).toContain("____ or bus?");
      await click(container, "Show answer");
      expect(document.activeElement?.textContent).toBe("taxi");
    });

    it("blanks all occurrences of the Review word, leaving other compounds alone", async () => {
      const input = vocab.wordCard("lesson", { id: "one", text: "T-shirt or t-shirt, not shirt.", vi: "Áo thun." }, "T-shirt");
      const old = new Date("2020-01-01");
      await putCard(vocab.reviewCard(createCard(input, old), Rating.Easy, old));
      const { container } = await openReview();
      expect(prompt(container).textContent).toContain("Áo thun.");
      expect(prompt(container).textContent).toContain("____ or ____, not shirt.");
      await click(container, "Show answer");
      expect(document.activeElement?.textContent).toBe("T-shirt");
    });

    it("is offered only with the pronunciation consent on and recognition supported", async () => {
      consent({ on: false });
      const off = await openReview("alpha");
      expect(buttonsNamed(off.container, "Say it")).toHaveLength(0);
      await off.unmount();
      await resetApp();

      consent({ supported: false });
      const unsupported = await openReview("alpha");
      expect(buttonsNamed(unsupported.container, "Say it")).toHaveLength(0);
      await unsupported.unmount();
      await resetApp();

      consent();
      const { container } = await openReview("alpha");
      expect(buttonsNamed(container, "Say it")).toHaveLength(1);
      await click(container, "Show answer");
      expect(buttonsNamed(container, "Say it")).toHaveLength(0);
    });

    it("shows what the browser heard against the front, never the back, and Try again repeats it", async () => {
      consent();
      const { container } = await openReview("good morning");
      await click(container, "Say it");
      expect(buttonsNamed(container, "Listening…")[0]?.getAttribute("aria-disabled")).toBe("true");
      expect(FakeRecognition.instances).toHaveLength(1);

      await hear("good evening");
      expect(container.textContent).toContain("What the browser heard: good evening");
      expect(container.querySelector('[data-motion="answer-nudge"]')).not.toBeNull();
      expect(container.textContent).toContain("The browser matched 1 of 2 words");
      expect(container.textContent).toContain('morning (you said "evening")');
      expect(container.textContent).not.toContain("good morning back");

      await click(container, "Try again");
      expect(container.textContent).not.toContain("What the browser heard");
      expect(document.activeElement).toBe(buttonsNamed(container, "Say it")[0]);
      await click(container, "Say it");
      expect(FakeRecognition.instances).toHaveLength(2);
    });

    it("shows check feedback once per matched and unmatched Say it attempt", async () => {
      consent();
      const { container } = await openReview("good morning");
      await click(container, "Say it");
      await hear("good morning");
      expect(container.querySelector('[data-motion="answer-correct"] [data-motion="answer-correct"]')).not.toBeNull();
      expect(container.querySelectorAll('[data-motion="answer-correct"]')).toHaveLength(2);

      await click(container, "Try again");
      await click(container, "Say it");
      await hear("good evening");
      expect(container.querySelector('[data-motion="answer-nudge"]')).not.toBeNull();
      expect(container.textContent).toContain("The browser matched 1 of 2 words");
    });

    it("names a negative word the browser did not hear, or heard besides", async () => {
      consent();
      const { container } = await openReview("I can't swim.");
      await click(container, "Say it");
      await hear("I can swim");
      expect(container.querySelector('[data-motion="answer-nudge"]')).not.toBeNull();
      expect(container.textContent).toContain('"can\'t" is missing, which changes the meaning of the sentence.');

      await click(container, "Try again");
      await click(container, "Say it");
      await hear("I can't never swim");
      expect(container.querySelector('[data-motion="answer-nudge"]')).not.toBeNull();
      expect(container.textContent).toContain('"never" is extra, which changes the meaning of the sentence.');
    });

    it("shows a recognition failure and Try again clears it", async () => {
      consent();
      const { container } = await openReview("alpha");
      await click(container, "Say it");
      await harnessAct(async () => {
        FakeRecognition.instances.at(-1)!.onerror?.({ error: "audio-capture" });
      });
      expect(container.textContent).toContain("No microphone was found. Connect a microphone and try again.");
      await click(container, "Try again");
      expect(container.textContent).not.toContain("No microphone was found.");
      expect(buttonsNamed(container, "Say it")).toHaveLength(1);
    });

    it("drops the result on Show answer and on the next card, and aborts a pending recognition on Show answer and on leaving", async () => {
      consent();
      const { container } = await openReview("alpha", "bravo", "charlie");
      await click(container, "Say it");
      await hear("alpha");
      expect(container.textContent).toContain("What the browser heard: alpha");
      await click(container, "Show answer");
      expect(container.textContent).not.toContain("What the browser heard");
      await rate(container, "Good");
      await waitForCondition(settledOn(container, "bravo"));
      expect(container.textContent).not.toContain("What the browser heard");
      expect(buttonsNamed(container, "Try again")).toHaveLength(0);
      expect(buttonsNamed(container, "Say it")).toHaveLength(1);

      await click(container, "Say it");
      const onReveal = FakeRecognition.instances.at(-1)!;
      await click(container, "Show answer");
      expect(onReveal.abort).toHaveBeenCalledOnce();
      expect(container.textContent).not.toContain("Speech recognition stopped");
      await rate(container, "Good");
      await waitForCondition(settledOn(container, "charlie"));
      expect(buttonsNamed(container, "Say it")).toHaveLength(1);

      await click(container, "Say it");
      const onLeave = FakeRecognition.instances.at(-1)!;
      await click(container, "Library");
      expect(onLeave.abort).toHaveBeenCalledOnce();
    });

    it("stops speech and clears its mark when Say it starts", async () => {
      consent();
      const speech = installSpeechFakes();
      const { container } = await openReview("alpha");
      await click(container, "Listen");
      await wordBoundary(speech, 0, 0);
      expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("alpha");

      speech.cancel.mockClear();
      await click(container, "Say it");
      expect(speech.cancel).toHaveBeenCalledOnce();
      expect(container.querySelector('[aria-current="true"]')).toBeNull();
      expect(FakeRecognition.instances).toHaveLength(1);
    });

    it("stops speech and clears its mark when a Say it result plays a Hear-word", async () => {
      consent();
      const speech = installSpeechFakes();
      const { container } = await openReview("good morning");
      await click(container, "Say it");
      await hear("good evening");
      await waitForCondition(hasText(container, 'morning (you said "evening")'));

      await click(container, "Listen");
      await wordBoundary(speech, 0, 0);
      expect(container.querySelector('[aria-current="true"]')?.textContent).toBe("good");
      await click(container, "morning");
      expect(speech.spoken.at(-1)?.text).toBe("morning");
      expect(container.querySelector('[aria-current="true"]')).toBeNull();
    });

    // PINNED: Say it informs only.
    it("never changes the card's schedule, due date or rating count, or the day's practice and XP", async () => {
      consent();
      const { container } = await openReview("alpha");
      const saveReview = vi.spyOn(vocabStore, "saveReview");
      const practice = vi.spyOn(progressStore, "recordPractice");
      const [before] = await getAllCards();
      const actionsBefore = await actionsToday();

      await click(container, "Say it");
      await hear("alpha");
      await waitForCondition(hasText(container, "The browser matched 1 of 1 words"));
      await click(container, "Try again");
      await click(container, "Say it");
      await harnessAct(async () => {
        FakeRecognition.instances.at(-1)!.onerror?.({ error: "no-speech" });
      });
      await harnessAct(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const [after] = await getAllCards();
      expect(after).toEqual(before);
      expect(after!.fsrs.due).toEqual(before!.fsrs.due);
      expect(after!.fsrs.reps).toBe(0);
      expect(saveReview).not.toHaveBeenCalled();
      expect(practice).not.toHaveBeenCalled();
      expect(await actionsToday()).toBe(actionsBefore);
      expect(buttonsNamed(container, "Show answer")).toHaveLength(1);
    });
  });
});
