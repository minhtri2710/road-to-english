import { afterEach, expect, it, vi } from "vitest";

import { buttonsNamed, click, clickElement, openLesson, resetApp, waitForCondition } from "../test/app";
import { installMediaDevices, installSpeechFakes } from "../test/browser";
import { setLang } from "./index";

afterEach(async () => {
  await resetApp();
  setLang("en");
});

it("shows Astryx's own strings in the interface language, and switches them while they are on screen", async () => {
  installSpeechFakes();
  vi.stubGlobal("MediaRecorder", class {});
  // The permission prompt stays open, so Record keeps loading.
  installMediaDevices(() => new Promise(() => {}));
  const { container } = await openLesson();
  await click(container, "Save to review");
  await waitForCondition(() => buttonsNamed(container, "Saved").length === 1);
  await click(container, "Saved");
  await click(container, "Good");
  await click(container, "Record");

  const astryxStrings = () => ({
    link: container.querySelector('a[href^="https://youglish.com/"]')?.textContent?.match(/\(.*\)/)?.[0],
    toasts: document.querySelector('[role="region"]:has([data-toast-id])')?.getAttribute("aria-label"),
    dismiss: document.querySelector("[data-toast-id] button[aria-label]")?.getAttribute("aria-label"),
    loading: container.querySelector('button[aria-busy="true"] [role="status"]')?.textContent,
  });
  const english = {
    link: "(opens in new tab)",
    toasts: "Notifications",
    dismiss: "Dismiss notification",
    loading: "Loading",
  };
  const switchLanguage = () => clickElement(container.querySelector<HTMLElement>('[data-testid="language-switch"]'), "Language switch");

  await vi.waitFor(() => expect(astryxStrings()).toEqual(english));
  await switchLanguage();
  expect(astryxStrings()).toEqual({
    link: "(mở trong tab mới)",
    toasts: "Thông báo",
    dismiss: "Bỏ qua thông báo",
    loading: "Đang tải",
  });
  await switchLanguage();
  expect(astryxStrings()).toEqual(english);
});
