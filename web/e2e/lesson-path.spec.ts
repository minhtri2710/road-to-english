import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { createLesson, expect, openLibraryLesson, test, TRANSCRIPT } from "./fixtures";

const LESSON = "At the Market";
const step = (page: Page, name: string) => page.getByRole("radiogroup", { name: "Lesson mode" }).getByRole("radio", { name });

async function expectAccessibleAndInsideViewport(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((violation) => violation.id)).toEqual([]);
  const outside = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>("main *"))
      .filter((element) => element.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
      .map((element) => element.tagName + ": " + (element.textContent ?? "").slice(0, 40)),
  );
  expect(outside).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test("the path runs from listening without text to recall and a free answer", async ({ page }) => {
  await openLibraryLesson(page, LESSON);
  await expect(page.getByRole("radiogroup", { name: "Lesson mode" }).getByRole("radio")).toHaveText([
    "Listen first",
    "Dictation",
    "Fill the blank",
    "Shadow",
    "Recall",
    "Speak",
  ]);

  await expect(step(page, "Shadow")).toBeChecked();
  await page.getByRole("button", { name: "Start by hearing the whole lesson" }).click();
  await expect(step(page, "Listen first")).toBeFocused();
  await expect(step(page, "Listen first")).toBeChecked();
  await expect(page.getByText("How much are the mangoes?")).toHaveCount(0);
  await page.getByRole("button", { name: "Play the lesson" }).click();
  await expect(page.getByText("What does the customer buy?")).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __spoken: string[] }).__spoken.length)).toBe(9);
  await expect(page.getByText("How much are the mangoes?")).toHaveCount(0);
  await expect(step(page, "Listen first")).toHaveAccessibleDescription("Done this visit");
  await page.getByRole("button", { name: "Mangoes and bananas" }).click();
  await expect(page.getByText("Not quite — the answer is: Mangoes and eggs")).toBeVisible();
  await expect(page.getByRole("list", { name: "Transcript" }).getByRole("listitem")).toHaveCount(9);
  await page.getByRole("button", { name: "Continue to Dictation" }).click();
  await expect(step(page, "Dictation")).toBeFocused();
  await expect(step(page, "Dictation")).toBeChecked();

  await step(page, "Recall").click();
  await expect(page.getByText("Xoài bao nhiêu tiền ạ?")).toBeVisible();
  await expect(page.getByText("How much are the mangoes?")).toHaveCount(0);
  const answers = page.getByLabel("Type it in English");
  await answers.first().fill("good morning how much are the mangoes");
  await answers.first().press("Enter");
  await expect(page.getByText("Correct: 7 of 7 words")).toBeVisible();
  await page.getByRole("button", { name: "Show answer" }).first().click();
  await expect(page.getByText("They are fifty thousand dong a kilo.")).toBeVisible();
  await page.getByRole("button", { name: "Not yet" }).click();
  await expect(page.getByText("It will come back in review.")).toBeVisible();
  // Both sentences now have a card: one rated Good, one Again.
  await expect(page.getByRole("button", { name: "Saved, remove from review deck" })).toHaveCount(2);
  // Another right sentence does not match the model: the learner decides, and only then is it recorded.
  await answers.first().fill("Is it sweet?");
  await answers.first().press("Enter");
  await expect(page.getByText("Reference: Are they sweet?")).toBeVisible();
  await expect(page.getByRole("button", { name: "Saved, remove from review deck" })).toHaveCount(2);
  await page.getByRole("button", { name: "My answer also works" }).click();
  await expect(page.getByRole("button", { name: "Saved, remove from review deck" })).toHaveCount(3);

  await step(page, "Speak").click();
  await expect(page.getByText("What do you usually buy at the market?")).toBeVisible();
  await expect(page.getByText(/Nothing is scored\./)).toBeVisible();
  for (const n of [1, 2, 3]) {
    await page.getByRole("button", { name: `Record take ${n}` }).click();
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.locator("audio")).toHaveCount(n);
  }
  await expect(page.getByRole("button", { name: /^Record take/ })).toHaveCount(3);
  await expect(step(page, "Speak")).toHaveAccessibleDescription("Done this visit");
  await page.getByRole("button", { name: "Start over" }).click();
  await expect(page.locator("audio")).toHaveCount(0);
});

test("a sentence missed in dictation is queued for review and named in the summary", async ({ page }) => {
  await openLibraryLesson(page, LESSON);
  await step(page, "Dictation").click();
  const ids = await page.getByLabel("What did you hear?").evaluateAll((inputs) => inputs.map((input) => input.id));
  for (const [index, id] of ids.entries()) {
    const form = page.locator("form", { has: page.locator(`[id="${id}"]`) });
    await form.getByLabel("What did you hear?").fill(index === 2 ? "Are they sweet" : "something else");
    await form.getByRole("button", { name: "Check" }).click();
  }
  const summary = page.getByRole("region", { name: "Lesson practised" });
  await expect(summary.getByText("Mastered: 0 of 9 sentences.")).toBeVisible();
  const queued = summary.getByRole("list", { name: "8 sentences you missed are now in your review" });
  await expect(queued.getByRole("listitem")).toHaveCount(8);
  await expect(queued.getByText("Are they sweet?")).toHaveCount(0);
});

test("Listen first hides a video lesson's clip caption until the text is revealed", async ({ page }) => {
  await createLesson(page, { title: "Listen video", text: TRANSCRIPT, videoUrl: "https://youtu.be/dQw4w9WgXcQ" });
  const clips = page.getByRole("button", { name: "Play clip" });
  await expect(clips.nth(1)).toBeEnabled();
  await clips.nth(1).click();
  await expect(page.getByTestId("video-caption")).toHaveText("This is the second line.");

  await step(page, "Listen first").click();
  await expect(page.getByTestId("video-caption")).toHaveCount(0);
  await expect(page.getByText("This is the second line.")).toHaveCount(0);
  await page.getByRole("button", { name: "Play the lesson" }).click();
  await expect(page.getByRole("list", { name: "Transcript" }).getByRole("listitem")).toHaveCount(2);
  await expect(page.getByTestId("video-caption")).toHaveText("This is the second line.");
});

test.describe("at 320px with 200% text", () => {
  test.use({ viewport: { width: 320, height: 740 } });

  for (const lang of ["en", "vi"] as const) {
    test(`the path's steps stay accessible and inside the screen (${lang})`, async ({ page }) => {
      if (lang === "vi") {
        await page.addInitScript(() => localStorage.setItem("road-to-english.lang", "vi"));
      }
      await page.goto("/#/lesson/at-the-market");
      await expect(page.getByRole("heading", { level: 1, name: LESSON })).toBeVisible();
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      const radios = page.getByRole("radiogroup").first().getByRole("radio");
      await expectAccessibleAndInsideViewport(page);

      await page.locator("button", { hasText: lang === "vi" ? "Bắt đầu bằng cách nghe cả bài" : "Start by hearing the whole lesson" }).click();
      await page.locator("button", { hasText: lang === "vi" ? "Phát cả bài" : "Play the lesson" }).click();
      await page.getByRole("button", { name: "Mangoes and eggs" }).click();
      await expect(page.locator("ol[aria-label] > li")).toHaveCount(9);
      await expect(page.locator("button", { hasText: lang === "vi" ? "Tiếp tục: Chép chính tả" : "Continue to Dictation" })).toBeVisible();
      await expectAccessibleAndInsideViewport(page);

      await radios.nth(4).click();
      await page.locator("form input").first().fill("good morning");
      await page.locator("form input").first().press("Enter");
      await expect(page.locator("button", { hasText: lang === "vi" ? "Câu của tôi cũng đúng" : "My answer also works" })).toBeVisible();
      await page.locator("button", { hasText: lang === "vi" ? "Xem đáp án" : "Show answer" }).first().click();
      await expectAccessibleAndInsideViewport(page);

      await radios.nth(5).click();
      await page.locator("button", { hasText: lang === "vi" ? "Ghi âm lần 1" : "Record take 1" }).click();
      await page.locator("button", { hasText: lang === "vi" ? "Dừng" : "Stop" }).click();
      await expect(page.locator("audio")).toHaveCount(1);
      await expectAccessibleAndInsideViewport(page);
    });
  }
});
