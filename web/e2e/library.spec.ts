import { expect, test, viewLink } from "./fixtures";

test("lesson badges align with the card end at desktop width", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  const card = page.getByRole("button", { name: "About Me" });
  const badge = card.locator('[title="80 WPM"]');
  const [cardBox, badgeBox, padding] = await Promise.all([
    card.boundingBox(),
    badge.boundingBox(),
    card.evaluate((element) => Number.parseFloat(getComputedStyle(element).paddingInlineEnd)),
  ]);
  expect(cardBox).not.toBeNull();
  expect(badgeBox).not.toBeNull();
  const trailingSpace = cardBox!.x + cardBox!.width - badgeBox!.x - badgeBox!.width;
  expect(trailingSpace, `badge trailing space ${trailingSpace}px should match card padding ${padding}px`).toBeLessThanOrEqual(padding + 1);
  expect(trailingSpace, `badge trailing space ${trailingSpace}px should match card padding ${padding}px`).toBeGreaterThanOrEqual(padding - 1);
});

test("the level filter narrows the library rows and survives a reload", async ({ page }) => {
  await page.goto("/");
  const groups = page.locator("main section").filter({ has: page.locator("h3") });
  await expect(groups.locator("h3")).toHaveText(["A1", "A2", "B1", "B2"]);
  await expect(groups.nth(0)).toContainText("0 of 12 practised");
  await expect(groups.nth(1)).toContainText("0 of 13 practised");
  await expect(groups.nth(2)).toContainText("0 of 12 practised");
  await expect(groups.nth(3)).toContainText("0 of 11 practised");
  await expect(page.getByRole("button", { name: "About Me" })).toHaveAccessibleName("About Me A1 · 9 sentences · 0 of 9 mastered 80 WPM");
  const firstLesson = page.getByRole("button", { name: "About Me" });
  await firstLesson.click();
  await expect(page.getByRole("heading", { level: 1, name: "About Me" })).toBeVisible();
  await expect(page.getByText("Level A1")).toBeVisible();
  await expect(page.getByText("My name is Lan.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to lessons" }).click();

  const rows = page.getByRole("button").filter({ hasText: /· \d+ sentences/ });
  await expect(rows.first()).toContainText("About Me");
  await expect(page.getByText("0 of 48 practised")).toBeVisible();

  const level = page.getByRole("radiogroup", { name: "Library level" });
  await level.getByRole("radio", { name: "B2" }).click();
  await expect(level.getByRole("radio", { name: "B2" })).toBeFocused();
  await expect(rows).toHaveCount(11);
  await expect(rows.first()).toContainText("B2 ·");
  await expect(page.getByText("B2: 0 of 11 practised")).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "B2: 0 of 11 practised" })).toHaveAttribute("aria-valuemax", "11");

  await page.reload();
  await expect(page.getByRole("radio", { name: "B2" })).toHaveAttribute("aria-checked", "true");
  await expect(rows).toHaveCount(11);
});

test("library completion progress reaches its new value", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radiogroup", { name: "Library level" }).getByRole("radio", { name: "B2" }).click();
  const progress = page.getByRole("progressbar", { name: "B2: 0 of 11 practised" });
  const fill = progress.locator("div");
  await expect(fill).toHaveCSS("width", "0px");
  const goalRing = page.getByRole("progressbar", { name: "0 of 10 practice actions today" });
  await expect(goalRing).toHaveAttribute("aria-valuenow", "0");

  await page.getByRole("button", { name: "Careful Decisions" }).click();
  await page.getByRole("radiogroup", { name: "Lesson mode" }).getByRole("radio", { name: "Dictation" }).click();
  const ids = await page.getByLabel("What did you hear?").evaluateAll((inputs) => inputs.map((input) => input.id));
  for (const id of ids) {
    const form = page.locator("form", { has: page.locator(`#${id}`) });
    await form.getByLabel("What did you hear?").fill("anything");
    await form.getByRole("button", { name: "Check" }).click();
  }
  await page.getByRole("region", { name: "Lesson practised" }).getByRole("button", { name: "Back to lessons" }).click();
  await expect(page.getByRole("button", { name: "Careful Decisions" })).toContainText("Practised");
  const changedProgress = page.getByRole("progressbar", { name: "B2: 1 of 11 practised" });
  const changedFill = changedProgress.locator("div");
  await expect(changedProgress).toHaveAttribute("aria-valuenow", "1");
  await expect.poll(() => changedFill.evaluate((element) => Number.parseFloat(getComputedStyle(element).width))).toBeGreaterThan(0);
});

test("Today offers Continue for the lesson opened last", async ({ page }) => {
  await page.goto("/");
  await expect(viewLink(page, "Library")).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Next: About Me")).toBeVisible();
  await page.getByRole("button", { name: "Daily Routine" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Daily Routine" })).toBeVisible();
  await page.getByRole("button", { name: "Back to lessons" }).click();

  await expect(page.getByText("Continue: Daily Routine")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Daily Routine" })).toBeVisible();
});

test("the own-lessons empty state's Create a lesson opens Manage and focuses the Title field", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "No lessons of your own yet" })).toBeVisible();
  await expect(page.getByText("Paste a transcript or any English text to practise it as a lesson.").first()).toBeVisible();
  await page.getByRole("button", { name: "Create a lesson" }).click();
  await expect(page).toHaveURL(/#\/manage$/);
  await expect(page.getByRole("heading", { level: 1, name: "Manage lessons and data" })).toBeVisible();
  await expect(page.getByLabel("Title")).toBeFocused();
  await expect(page.getByRole("heading", { level: 2, name: "Import text" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Your data" })).toBeVisible();
});

test("the Today card's goal picker survives a reload", async ({ page }) => {
  await page.goto("/");
  const today = page.getByRole("heading", { name: "Today" }).locator("xpath=../..");
  await expect(today.getByText("0 of 10 practice actions today")).toBeVisible();
  await today.getByRole("button", { name: "20 Intense" }).click();
  await expect(today.getByRole("progressbar", { name: "0 of 20 practice actions today" })).toHaveAttribute("aria-valuemax", "20");

  await page.reload();
  await expect(today.getByText("0 of 20 practice actions today")).toBeVisible();
  await expect(today.getByRole("button", { name: "20 Intense" })).toHaveAttribute("aria-pressed", "true");
});

test("the goal picker changes the mounted progress ring after practice", async ({ page }) => {
  await page.goto("/");
  const today = page.getByRole("heading", { name: "Today" }).locator("xpath=../..");
  await expect(today.getByText("Start a new streak today")).toBeVisible();
  const lesson = page.getByRole("button", { name: "Greetings & Basics" });
  await expect(lesson).toBeVisible();
  await lesson.click();
  await page.getByRole("radiogroup", { name: "Lesson mode" }).getByRole("radio", { name: "Dictation" }).click();
  await page.getByLabel("What did you hear?").first().fill("Good morning");
  await page.getByRole("button", { name: "Check" }).first().click();
  await expect(page.getByText(/^Reference:/).first()).toBeVisible();
  await page.getByRole("button", { name: "Back to lessons" }).click();
  await expect(today.getByText("1 of 10 practice actions today")).toBeVisible();

  const ring = today.locator('[role="progressbar"]');
  const circle = ring.locator("circle").nth(1);
  // Listen before the click: a 200ms transition can end before a poll sees it running.
  await circle.evaluate((element) => {
    element.dataset.testNodeIdentity = "original";
    element.addEventListener("transitionrun", (event) => {
      if ((event as TransitionEvent).propertyName === "stroke-dashoffset") element.dataset.dashoffsetTransition = "run";
    });
  });
  const before = await circle.evaluate((element) => Number.parseFloat(getComputedStyle(element).strokeDashoffset));
  await today.getByRole("button", { name: "5 Light" }).click();
  await expect(today.getByText("1 of 5 practice actions today")).toBeVisible();
  await expect(circle).toHaveAttribute("data-test-node-identity", "original");
  await expect(circle).toHaveAttribute("data-dashoffset-transition", "run");
  await expect.poll(() => circle.evaluate((element) => Number.parseFloat(getComputedStyle(element).strokeDashoffset))).not.toBe(before);
});

test("the week view marks today as practised after a practice action", async ({ page }) => {
  await page.goto("/");
  const today = page.getByRole("heading", { name: "Today" }).locator("xpath=../..");
  const todayMark = today.getByRole("list", { name: "This week" }).locator('li[aria-current="date"]');
  await expect(today.getByText("Start a new streak today")).toBeVisible();
  await expect(todayMark).toContainText("not practised");

  await page.getByRole("button", { name: "Greetings & Basics" }).click();
  await page.getByRole("radiogroup", { name: "Lesson mode" }).getByRole("radio", { name: "Dictation" }).click();
  await page.getByLabel("What did you hear?").first().fill("Good morning");
  await page.getByRole("button", { name: "Check" }).first().click();
  await expect(page.getByText(/^Reference:/).first()).toBeVisible();
  await page.getByRole("button", { name: "Back to lessons" }).click();

  await expect(today.getByText("1-day streak")).toBeVisible();
  await expect(todayMark).toContainText("✓");
  await expect(todayMark).not.toContainText("not practised");
  await expect(today.getByText("1 of 10 practice actions today")).toBeVisible();
});

test.describe("first-run welcome", () => {
  test.use({ welcomed: false });

  test("the welcome sets level and goal, and stays done across a reload", async ({ page }) => {
    await page.goto("/");
    const welcome = page.getByRole("region", { name: "Welcome to Road to English" });
    await expect(welcome.getByText("Step 1 of 2")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Today" })).toHaveCount(0);
    const rows = page.getByRole("button").filter({ hasText: /· \d+ sentences/ });

    await welcome.getByRole("radiogroup", { name: "English level" }).getByRole("radio", { name: "B2" }).click();
    await expect(rows).toHaveCount(11);
    await welcome.getByRole("button", { name: "Next" }).click();
    await expect(welcome.getByText("Step 2 of 2")).toBeVisible();
    await expect(welcome.getByText("How much practice a day?")).toBeFocused();
    await welcome.getByRole("button", { name: "5 Light" }).click();
    await welcome.getByRole("button", { name: "Done" }).click();

    await expect(welcome).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Today" })).toBeFocused();
    await expect(page.getByText("0 of 5 practice actions today")).toBeVisible();
    await page.reload();
    await expect(page.getByText("0 of 5 practice actions today")).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "Library level" }).getByRole("radio", { name: "B2" })).toHaveAttribute("aria-checked", "true");
    await expect(rows).toHaveCount(11);
    await expect(welcome).toHaveCount(0);
  });

  test("Skip on step 1 keeps the defaults and shows the Today card", async ({ page }) => {
    await page.goto("/");
    const welcome = page.getByRole("region", { name: "Welcome to Road to English" });
    await welcome.getByRole("button", { name: "Skip" }).click();
    await expect(welcome).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Today" })).toBeFocused();
    await expect(page.getByText("0 of 10 practice actions today")).toBeVisible();
    await expect(page.getByText("0 of 48 practised")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
    await expect(welcome).toHaveCount(0);
  });
});
