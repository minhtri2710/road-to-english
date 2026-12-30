import { describe, expect, it } from "vitest";

import { reviveSyncState } from "./backup";
import { MAX_KEY_BYTES } from "./vocab";

const fsrsFields = {
  stability: 2.5,
  difficulty: 4.2,
  elapsed_days: 1,
  scheduled_days: 2,
  learning_steps: 0,
  reps: 3,
  lapses: 0,
  state: 2,
};

function state(overrides: Record<string, unknown> = {}) {
  return {
    cards: [
      {
        id: "lesson-1:sentence-1",
        front: "hello",
        back: "answer",
        source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "" },
        fsrs: { ...fsrsFields, due: "2026-01-01T00:00:00Z" },
        updatedAt: "2026-01-01T00:00:00.000Z",
        deletedAt: null,
      },
    ],
    practiceDays: [{ date: "2026-01-01" }],
    lessonCompletion: [{ lessonId: "lesson-1" }], learnProgress: [],
    ...overrides,
  };
}

function revives(value: unknown): boolean {
  try {
    reviveSyncState(value);
    return true;
  } catch {
    return false;
  }
}

describe("sync state validation", () => {
  it.each([
    ["2026-01-01T00:00:00Z", true],
    ["0001-01-01T00:00:00.5Z", true],
    ["0001-01-01T00:00:00.123Z", true],
    ["2026-01-01T00:00:00,5Z", false],
    ["2026-01-01T00:00:00.1234Z", false],
    ["2026-01-01T00:00:00.Z", false],
    ["2026-01-01T00:00:00+07:00", false],
    ["2026-02-30T00:00:00Z", false],
    ["2026-01-01T24:00:00Z", false],
    ["2026-01-01T00:60:00Z", false],
    ["2026-01-01T00:00:60Z", false],
    ["0000-01-01T00:00:00Z", false],
    ["2026", false],
  ])("timestamp %s is %s", (value, valid) => {
    expect(revives(state({ cards: [{ ...state().cards[0], fsrs: { ...fsrsFields, due: value } }] }))).toBe(valid);
  });

  it.each([
    ["2026-01-01", true],
    ["2024-02-29", true],
    ["2026-02-30", false],
    ["2026-13-01", false],
    ["2026-1-1", false],
    ["0000-01-01", false],
    ["2026", false],
  ])("day key %s is %s", (value, valid) => {
    expect(revives(state({ practiceDays: [{ date: value }] }))).toBe(valid);
  });

  it("revives valid timestamps and dates", () => {
    const revived = reviveSyncState({
      ...state(),
      cards: [
        {
          ...state().cards[0],
          fsrs: {
            ...fsrsFields,
            due: "0001-01-01T00:00:00.123Z",
            last_review: "2024-02-29T23:59:59Z",
          },
        },
      ],
      practiceDays: [{ date: "2024-02-29" }],
    });
    expect(revived.cards[0]?.fsrs.due).toBeInstanceOf(Date);
    expect(revived.cards[0]?.fsrs.last_review).toBeInstanceOf(Date);
    expect(revived.practiceDays).toEqual([{ date: "2024-02-29" }]);
  });

  it.each([
    ["NUL in card back", { back: "answer\u0000" }],
    ["NUL in card text", { front: "hello\u0000" }],
    ["NUL in lesson id", { source: { lessonId: "lesson\u0000-1", sentenceId: "sentence-1", word: "" }, id: "lesson\u0000-1:sentence-1" }],
    ["duplicate card id", { cards: [state().cards[0], state().cards[0]] }],
    ["card id mismatch", { id: "other:sentence-1" }],
    ["missing word", { source: { lessonId: "lesson-1", sentenceId: "sentence-1" } }],
    ["word card with sentence id", { source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "hello" } }],
    ["word with colon", { source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "a:b" }, id: "lesson-1:sentence-1:a:b" }],
    ["uppercase word", { source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "Hello" }, id: "lesson-1:sentence-1:Hello" }],
    ["uppercase non-ASCII word", { source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "Caf\u00e9" }, id: "lesson-1:sentence-1:Caf\u00e9" }],
    ["NFD word", { source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "cafe\u0301" }, id: "lesson-1:sentence-1:cafe\u0301" }],
    ["missing updatedAt", { updatedAt: undefined }],
    ["null updatedAt", { updatedAt: null }],
    ["invalid updatedAt", { updatedAt: "2026-01-01T00:00:00+07:00" }],
    ["missing deletedAt", { deletedAt: undefined }],
    ["invalid deletedAt", { deletedAt: "yesterday" }],
    ["null cards", { cards: null }],
    ["null practice days", { practiceDays: null }],
    ["null lesson completion", { lessonCompletion: null }],
    ["missing learn progress", { learnProgress: undefined }],
    ["null learn progress", { learnProgress: null }],
  ])("rejects %s", (_name, cardOverrides) => {
    const overrides = cardOverrides as Record<string, unknown>;
    const next = "cards" in overrides || "practiceDays" in overrides || "lessonCompletion" in overrides || "learnProgress" in overrides
      ? { ...state(), ...overrides }
      : { ...state(), cards: [{ ...state().cards[0], ...overrides }] };
    expect(() => reviveSyncState(next)).toThrow();
  });

  const invalidFsrs: [keyof typeof fsrsFields, unknown[]][] = [
    ["stability", [undefined, -0.5, null, "1", Infinity, NaN]],
    ["difficulty", [undefined, -1, null, true]],
    ["elapsed_days", [undefined, -1, 1.5, null]],
    ["scheduled_days", [undefined, -1, 0.5, "2"]],
    ["learning_steps", [undefined, -1, 1.25, null]],
    ["reps", [undefined, -1, 1.5, 9007199254740992, null]],
    ["lapses", [undefined, -1, 2.5, []]],
    ["state", [undefined, -1, 4, 1.5, null]],
  ];
  it.each(invalidFsrs.flatMap(([key, values]) => values.map((value) => [key, value] as const)))(
    "rejects fsrs %s = %s",
    (key, value) => {
      const fsrs: Record<string, unknown> = { ...fsrsFields, due: "2026-01-01T00:00:00Z" };
      if (value === undefined) {
        delete fsrs[key];
      } else {
        fsrs[key] = value;
      }
      expect(() => reviveSyncState({ ...state(), cards: [{ ...state().cards[0], fsrs }] })).toThrow(
        "Invalid card at index 0.",
      );
    },
  );

  it.each([
    ["state", 3],
    ["reps", Number.MAX_SAFE_INTEGER],
    ["stability", 0],
    ["difficulty", 10.75],
  ] as const)("accepts fsrs %s = %s", (key, value) => {
    const fsrs = { ...fsrsFields, due: "2026-01-01T00:00:00Z", [key]: value };
    expect(() => reviveSyncState({ ...state(), cards: [{ ...state().cards[0], fsrs }] })).not.toThrow();
  });

  it("rejects a card whose id is over MAX_KEY_BYTES", () => {
    const withLesson = (lessonId: string) => ({
      ...state(),
      cards: [{ ...state().cards[0], id: `${lessonId}:sentence-1`, source: { ...state().cards[0].source, lessonId } }],
    });
    const atCap = "l".repeat(MAX_KEY_BYTES - ":sentence-1".length);
    expect(revives(withLesson(atCap))).toBe(true);
    expect(revives(withLesson(`${atCap}l`))).toBe(false);
  });

  it("rejects a lesson completion whose lessonId is over MAX_KEY_BYTES", () => {
    const atCap = "l".repeat(MAX_KEY_BYTES);
    expect(revives(state({ lessonCompletion: [{ lessonId: atCap }], learnProgress: [] }))).toBe(true);
    expect(revives(state({ lessonCompletion: [{ lessonId: `${atCap}l` }], learnProgress: [] }))).toBe(false);
  });

  it("accepts sentence and word cards", () => {
    expect(() => reviveSyncState({
      ...state(),
      cards: [
        state().cards[0],
        {
          ...state().cards[0],
          id: "lesson-1:sentence-1:hello",
          source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "hello" },
        },
        {
          ...state().cards[0],
          id: "lesson-1:sentence-1:t-shirt",
          source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "t-shirt" },
        },
      ],
    })).not.toThrow();
  });

  it("accepts a non-ASCII word card", () => {
    expect(revives({
      ...state(),
      cards: [{
        ...state().cards[0],
        id: "lesson-1:sentence-1:caf\u00e9",
        source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "caf\u00e9" },
      }],
    })).toBe(true);
  });

  it("revives only the sync stores, never user lessons", () => {
    expect(Object.keys(reviveSyncState({ ...state(), userLessons: [] })).sort()).toEqual([
      "cards",
      "learnProgress",
      "lessonCompletion",
      "practiceDays",
    ]);
  });

  it("keeps valid Learn progress and rejects a broken entry", () => {
    const progress = { lessonId: "lesson-1", passed: ["s1", "s2"], skipsUsed: 1, updatedAt: "2026-09-22T10:00:00Z" };
    expect(reviveSyncState({ ...state(), learnProgress: [progress] }).learnProgress).toEqual([progress]);
    const dated = { ...progress, passedAt: ["2026-09-22T09:00:00Z", "2026-09-22T10:00:00Z"], resetAt: "2026-09-22T08:00:00Z" };
    expect(reviveSyncState({ ...state(), learnProgress: [dated] }).learnProgress).toEqual([dated]);
    for (const broken of [
      { ...progress, lessonId: "" },
      { ...progress, passed: ["s1", "s1"] },
      { ...progress, passed: [""] },
      { ...progress, skipsUsed: -1 },
      { ...progress, skipsUsed: 1.5 },
      { ...progress, updatedAt: "yesterday" },
      { ...dated, passedAt: ["2026-09-22T09:00:00Z"] },
      { ...dated, passedAt: ["2026-09-22T09:00:00Z", "yesterday"] },
      { ...dated, resetAt: "yesterday" },
    ]) {
      expect(() => reviveSyncState({ ...state(), learnProgress: [broken] }), JSON.stringify(broken)).toThrow(
        "Invalid Learn progress at index 0.",
      );
    }
    expect(() => reviveSyncState({ ...state(), learnProgress: [progress, progress] })).toThrow("Invalid Learn progress at index 1.");
    expect(() => reviveSyncState({ ...state(), learnProgress: {} })).toThrow("Invalid backup stores.");
  });

  it("accepts live and tombstone cards", () => {
    const revived = reviveSyncState({
      ...state(),
      cards: [
        state().cards[0],
        {
          ...state().cards[0],
          id: "lesson-1:sentence-1:hello",
          source: { lessonId: "lesson-1", sentenceId: "sentence-1", word: "hello" },
          deletedAt: "2026-01-02T00:00:00.000Z",
        },
      ],
    });
    expect(revived.cards.map((card) => card.deletedAt)).toEqual([null, "2026-01-02T00:00:00.000Z"]);
  });

  it("accepts an empty card back", () => {
    expect(() => reviveSyncState({
      ...state(),
      cards: [{ ...state().cards[0], back: "" }],
    })).not.toThrow();
  });

  it("accepts absent and null last_review according to the server contract", () => {
    expect(() => reviveSyncState(state())).not.toThrow();
    expect(() => reviveSyncState({
      ...state(),
      cards: [{ ...state().cards[0], fsrs: { ...fsrsFields, due: "2026-01-01T00:00:00Z", last_review: null } }],
    })).not.toThrow();
  });
});

// W2: a revived card has exactly the VocabCard fields: an incoming dirty, from a reply or a backup file, is dropped.
describe("reviveSyncState card fields", () => {
  it("drops dirty and any other extra card key", () => {
    const input = state();
    Object.assign(input.cards[0]!, { dirty: true, extra: 1 });
    expect(Object.keys(reviveSyncState(input).cards[0]!).sort()).toEqual(["back", "deletedAt", "front", "fsrs", "id", "source", "updatedAt"]);
  });
});
