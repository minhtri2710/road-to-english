import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { todayKey } from "../lib/progress";
import * as progressStore from "../lib/progressStore";
import { harnessAct, waitForCondition } from "../test/app";
import { useProgress } from "./progress";

let practise: () => Promise<unknown>;

function ErrorProbe() {
  const { error, recordPractice } = useProgress();
  practise = () => recordPractice({ newCard: false });
  return createElement("output", null, error?.message ?? "no error");
}

function Probe() {
  const { actionsToday, newCardsToday } = useProgress();
  return createElement("output", null, `${actionsToday} actions, ${newCardsToday} new`);
}

it("keeps a failed save on screen when the tab gets the focus back, until a save works", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await harnessAct(async () => {
    root.render(createElement(ErrorProbe));
  });
  const save = vi.spyOn(progressStore, "recordPractice").mockRejectedValueOnce(new Error("disk full"));
  const read = vi.spyOn(progressStore, "readProgressSnapshot");
  await harnessAct(async () => {
    await practise();
  });
  expect(container.textContent).toBe("disk full");
  await harnessAct(async () => {
    window.dispatchEvent(new Event("focus"));
    await read.mock.results.at(-1)?.value;
  });
  expect(read).toHaveBeenCalled();
  expect(container.textContent).toBe("disk full");
  await harnessAct(async () => {
    await practise();
  });
  expect(container.textContent).toBe("no error");
  save.mockRestore();
  read.mockRestore();
  await harnessAct(async () => {
    root.unmount();
  });
});

it("shows practice from another tab when this one gets the focus back", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await harnessAct(async () => {
    root.render(createElement(Probe));
  });
  expect(container.textContent).toBe("0 actions, 0 new");
  await progressStore.recordPractice(todayKey(new Date()), { newCard: true });
  await harnessAct(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  await waitForCondition(() => container.textContent === "1 actions, 1 new");
  await harnessAct(async () => {
    root.unmount();
  });
});
