import { createElement, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Rating, type VocabCard } from "../lib/vocab";
import { getAllCards, putCard, saveReview } from "../lib/vocabStore";
import { useVocabDeck } from "./vocab";
import { harnessAct } from "../test/app";
import { card } from "../test/fixtures";

vi.mock("../lib/vocabStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/vocabStore")>()),
  getAllCards: vi.fn(),
}));

let current: ReturnType<typeof useVocabDeck>;

function Probe() {
  const deck = useVocabDeck();
  current = deck;
  return createElement("output", null, deck.loading ? "loading" : [...deck.savedCardIds].join(","));
}

afterEach(() => {
  vi.mocked(getAllCards).mockReset();
});

function DueProbe() {
  const deck = useVocabDeck();
  return createElement("output", null, `${deck.due.length} due, next in ${deck.nextDueInMinutes}`);
}

describe("useVocabDeck", () => {
  it("keeps its clock moving while nothing else happens", async () => {
    vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
    const container = document.createElement("div");
    const root = createRoot(container);
    try {
      vi.mocked(getAllCards).mockResolvedValue([card("soon", new Date("2026-01-01T00:10:00Z")), card("later", new Date("2026-01-01T01:30:00Z"))]);
      await harnessAct(async () => {
        root.render(createElement(DueProbe));
      });
      expect(container.textContent).toBe("0 due, next in 10");
      await harnessAct(async () => {
        await vi.advanceTimersByTimeAsync(8 * 60_000);
      });
      expect(container.textContent).toBe("0 due, next in 2");
      await harnessAct(async () => {
        await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
      });
      expect(container.textContent).toBe("2 due, next in null");
    } finally {
      await harnessAct(async () => {
        root.unmount();
      });
      vi.useRealTimers();
    }
  });

  it("keeps the loaded cards on screen while a later refresh runs", async () => {
    vi.mocked(getAllCards).mockResolvedValue([card("first")]);
    const container = document.createElement("div");
    const root = createRoot(container);
    await harnessAct(async () => {
      root.render(createElement(Probe));
    });
    expect(container.textContent).toBe("lesson-1:first");
    vi.mocked(getAllCards).mockImplementation(() => new Promise(() => {}));
    await harnessAct(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(container.textContent).toBe("lesson-1:first");
    await harnessAct(async () => {
      root.unmount();
    });
  });

  it("keeps a review saved in another tab when a card is removed from a stale deck", async () => {
    const loaded = card("stale-tab");
    await putCard(loaded);
    vi.mocked(getAllCards).mockResolvedValue([loaded]);
    const root = createRoot(document.createElement("div"));
    await harnessAct(async () => {
      root.render(createElement(Probe));
    });
    expect(await saveReview(loaded, Rating.Good, new Date("2026-01-02T00:00:00Z"))).toBe(true);
    await harnessAct(async () => {
      expect((await current.removeCard(loaded.id)).fsrs.reps).toBe(1);
    });
    await harnessAct(async () => {
      root.unmount();
    });
  });

  it("ignores a superseded refresh that resolves last", async () => {
    const pending: ((cards: VocabCard[]) => void)[] = [];
    vi.mocked(getAllCards).mockImplementation(() => new Promise((resolve) => pending.push(resolve)));
    const container = document.createElement("div");
    const root = createRoot(container);
    await harnessAct(async () => {
      root.render(createElement(StrictMode, null, createElement(Probe)));
    });
    await harnessAct(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    const latest = pending.length - 1;
    await harnessAct(async () => {
      pending[latest]([card("new")]);
    });
    expect(container.textContent).toBe("lesson-1:new");
    await harnessAct(async () => {
      pending.slice(0, latest).forEach((resolve) => resolve([card("stale")]));
    });
    expect(container.textContent).toBe("lesson-1:new");
    await harnessAct(async () => {
      root.unmount();
    });
  });
});
