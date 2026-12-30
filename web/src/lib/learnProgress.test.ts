import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { withDb, type StoredLearnProgress } from "./db";
import {
  applyLearnChange,
  onLearnProgressChanged,
  notifyLearnProgressChanged,
  readLearnProgress,
  mergeLearn,
  SKIPS_PER_LESSON,
} from "./learnProgress";

type Row = Omit<StoredLearnProgress, "lessonId">;
const { cases } = JSON.parse(
  readFileSync(`${import.meta.dirname}/../../../api/internal/storage/testdata/learn-merge.json`, "utf8"),
) as { cases: { name: string; rows: Row[]; want: Row }[] };

function permutations<T>(items: T[]): T[][] {
  return items.length < 2
    ? [items]
    : items.flatMap((item, i) => permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]));
}

function instants(row: StoredLearnProgress) {
  return {
    passed: Object.fromEntries(row.passed.map((id, i) => [id, Date.parse(row.passedAt![i]!)])),
    skipsUsed: row.skipsUsed,
    updatedAt: Date.parse(row.updatedAt),
    resetAt: row.resetAt ? Date.parse(row.resetAt) : null,
  };
}

describe("mergeLearn", () => {
  it.each(cases)("in any order, and again: $name", ({ rows, want }) => {
    for (const order of permutations(rows.map((row) => ({ lessonId: "l1", ...row })))) {
      const merged = order.reduce(mergeLearn);
      expect(instants(merged)).toEqual(instants({ lessonId: "l1", ...want }));
      for (const row of order) expect(mergeLearn(merged, row)).toEqual(merged);
    }
  });
});

describe("learn progress", () => {
  it("round-trips a lesson's passed sentences and skips, stamped with the write time", async () => {
    await applyLearnChange("l1", { kind: "pass", sentenceId: "s1" }, new Date("2026-09-22T10:00:00Z"));
    await applyLearnChange("l1", { kind: "skip", sentenceId: "s2" }, new Date("2026-09-22T10:00:00Z"));
    expect(await readLearnProgress("l1")).toEqual({ passed: ["s1", "s2"], skipsUsed: 1 });
    expect(await readLearnProgress("l2")).toEqual({ passed: [], skipsUsed: 0 });
    expect(await withDb((db) => db.get("learnProgress", "l1"))).toMatchObject({
      lessonId: "l1",
      passed: ["s1", "s2"],
      skipsUsed: 1,
      updatedAt: "2026-09-22T10:00:00.001Z",
    });
  });

  it("keeps empty progress and its time, so a Start over can sync", async () => {
    await applyLearnChange("l1", { kind: "pass", sentenceId: "s1" }, new Date("2026-09-22T10:00:00Z"));
    await applyLearnChange("l1", { kind: "reset" }, new Date("2026-09-22T11:00:00Z"));
    const resetAt = "2026-09-22T11:00:00.000Z";
    expect(await withDb((db) => db.get("learnProgress", "l1"))).toMatchObject({ passed: [], passedAt: [], skipsUsed: 0, resetAt });
    await applyLearnChange("l1", { kind: "pass", sentenceId: "s2" }, new Date("2026-09-22T12:00:00Z"));
    expect(await withDb((db) => db.get("learnProgress", "l1"))).toMatchObject({
      passed: ["s2"], passedAt: ["2026-09-22T12:00:00.000Z"], resetAt,
    });
  });

  it("dates the sentences of a row stored before passedAt when it changes", async () => {
    await withDb((db) => db.put("learnProgress", { lessonId: "l1", passed: ["s1"], skipsUsed: 1, updatedAt: "2026-09-22T10:00:00.000Z" }));
    await applyLearnChange("l1", { kind: "pass", sentenceId: "s2" }, new Date("2026-09-22T11:00:00Z"));
    expect(await withDb((db) => db.get("learnProgress", "l1"))).toEqual({
      lessonId: "l1", passed: ["s1", "s2"], passedAt: ["2026-09-22T10:00:00.000Z", "2026-09-22T11:00:00.000Z"],
      skipsUsed: 1, resetAt: null, updatedAt: "2026-09-22T11:00:00.000Z",
    });
  });

  it("commits overlapping changes atomically: a same-sentence race costs one skip", async () => {
    await Promise.all([
      applyLearnChange("l1", { kind: "skip", sentenceId: "s1" }),
      applyLearnChange("l1", { kind: "skip", sentenceId: "s1" }),
    ]);
    expect(await readLearnProgress("l1")).toEqual({ passed: ["s1"], skipsUsed: 1 });
  });

  it("keeps several concurrent distinct skips, and a skip at the cap does not pass", async () => {
    await Promise.all([
      applyLearnChange("l1", { kind: "skip", sentenceId: "s1" }),
      applyLearnChange("l1", { kind: "skip", sentenceId: "s2" }),
      applyLearnChange("l1", { kind: "skip", sentenceId: "s3" }),
    ]);
    const progress = await readLearnProgress("l1");
    expect(progress.skipsUsed).toBe(SKIPS_PER_LESSON);
    expect(new Set(progress.passed)).toEqual(new Set(["s1", "s2", "s3"]));
    const stored = await withDb((db) => db.get("learnProgress", "l1"));
    // A skip at the cap is a no-op: it does not pass, stamp, or write anything.
    expect(
      await applyLearnChange("l1", { kind: "skip", sentenceId: "s4" }),
    ).toEqual(progress);
    expect(await withDb((db) => db.get("learnProgress", "l1"))).toEqual(stored);
  });

  it("stamps each successive edit later than the stored one, even when the clock goes backwards", async () => {
    await applyLearnChange("l1", { kind: "pass", sentenceId: "s1" }, new Date("2026-09-22T10:00:00Z"));
    await applyLearnChange("l1", { kind: "pass", sentenceId: "s2" }, new Date("2026-09-22T10:00:00Z"));
    const second = await withDb((db) => db.get("learnProgress", "l1"));
    expect(second?.updatedAt).toBe("2026-09-22T10:00:00.001Z");
    await applyLearnChange("l1", { kind: "pass", sentenceId: "s3" }, new Date("2026-09-22T09:00:00Z"));
    expect(await withDb((db) => db.get("learnProgress", "l1"))).toMatchObject({
      updatedAt: "2026-09-22T10:00:00.002Z",
    });
  });

  it("tells listeners when progress changed elsewhere", () => {
    let calls = 0;
    const stop = onLearnProgressChanged(() => calls++);
    notifyLearnProgressChanged();
    stop();
    notifyLearnProgressChanged();
    expect(calls).toBe(1);
  });
});
