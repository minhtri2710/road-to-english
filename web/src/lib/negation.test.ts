import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Lesson } from "../api/lessons";
import { PASS_SCORE, scoreShadow } from "./shadowScore";

const slips = (heard: string, reference: string) =>
  scoreShadow(heard, reference).negationSlips.map(({ kind, word }) => `${kind} ${word}`);

describe("a negative word that differs", () => {
  it.each([
    ["I can swim", "I can't swim.", ["missing can't"]],
    ["I can't swim", "I can swim.", ["extra can't"]],
    ["I cannot swim", "I can swim.", ["extra cannot"]],
    ["I can not swim", "I can swim.", ["extra not"]],
    ["I can swim", "I can not swim.", ["missing not"]],
    ["I do know", "I don’t know.", ["missing don’t"]],
    ["I don't know", "I do know.", ["extra don't"]],
    ["My English is great to be honest", "My English isn't great, to be honest.", ["missing isn't"]],
    ["My English isn't great to be honest", "My English is great, to be honest.", ["extra isn't"]],
    ["Really he stops talking at home", "Really? He never stops talking at home.", ["missing never"]],
    ["Really he never stops talking at home", "Really? He stops talking at home.", ["extra never"]],
    ["Now I can run five kilometres with stopping", "Now I can run five kilometres without stopping.", ["missing without"]],
    ["I've already tried restarting it but something happened", "I've already tried restarting it, but nothing happened.", ["missing nothing"]],
    ["long time see how have you been", "Long time no see. How have you been?", ["missing no"]],
    ["I know why he can't come", "I don't know why he can't come.", ["missing don't"]],
    ["I don't know why he can come", "I don't know why he can't come.", ["missing can't"]],
    ["I know why he can come", "I don't know why he can't come.", ["missing don't", "missing can't"]],
    ["I do not do my homework at night", "I do my homework at night.", ["extra not"]],
    ["I had never had a car", "I had a car.", ["extra never"]],
    ["Close the door don't close the door please", "Close the door, please.", ["extra don't"]],
    ["nobody's at home today", "Somebody's at home today.", ["extra nobody's"]],
    ["He never stops he never stops", "He never stops, he stops.", ["extra never"]],
    ["He never said he never talks", "He never said he talks.", ["extra never"]],
    ["I can't I cannot swim", "I can swim.", ["extra can't", "extra cannot"]],
    ["I do not like I don't like cold weather", "I like cold weather.", ["extra not", "extra don't"]],
    ["I don't like I do like cold weather", "I like cold weather.", ["extra don't"]],
    ["I can't swim I can. Not today", "I can't swim today.", ["extra not"]],
    ["He does not stop he doesn't stop", "He doesn't stop, he does stop.", ["extra doesn't"]],
    ["Sometimes deciding is not a decision in itself", "Sometimes not deciding is a decision in itself.", ["missing not", "extra not"]],
  ])("fails %j for %j", (heard, reference, expected) => {
    const result = scoreShadow(heard, reference);
    expect(slips(heard, reference)).toEqual(expected);
    expect(result.passed).toBe(false);
    expect(result.score).toBeLessThan(PASS_SCORE);
  });

  it("marks the word a miss with what was heard, and shows an extra one in its place", () => {
    expect(scoreShadow("I can swim", "I can't swim.").words[1]).toEqual({ word: "can't", level: "miss", score: 0, heard: "can" });
    expect(scoreShadow("I can't swim", "I can swim.").words[1]).toEqual({ word: "can", level: "miss", score: 0, heard: "can't" });
    expect(scoreShadow("I can not swim", "I can swim.").words[2]).toEqual({ word: "not", level: "miss", score: 0, extra: true });
  });
});

it.each([
  ["cannot for can't", "I cannot swim", "I can't swim."],
  ["both of two negatives in another form", "I do not know why he cannot come", "I don't know why he can't come."],
  ["another negative verb", "I could not find my passport this morning", "I can't find my passport this morning."],
  ["isn't for 's not", "he isn't at home today because he is ill", "He's not at home today because he is ill."],
  ["a restart", "I can't um I can't swim", "I can't swim."],
  ["two restarts", "I can't I can't I can't swim", "I can't swim."],
  ["a stutter before a restart", "I I can't I can't swim", "I can't swim."],
  ["a restart in a shorter form", "I do not like I don't like cold weather", "I don't like cold weather."],
  ["a restart in a longer form", "I don't like I do not like cold weather", "I don't like cold weather."],
  ["a restart of the full form", "I don't like um I do not like cold weather", "I do not like cold weather."],
  ["restarts in three forms", "I can not I cannot I can't swim", "I can't swim."],
  ["a restart with another contraction", "he is not he's not at home today", "He's not at home today."],
  ["a restart whose form the next words settle", "he's never he has never been to Japan", "He has never been to Japan."],
  ["a restart right only the first time", "he's not he is not finished with it", "He's not finished with it."],
  ["nothing has for nothing's", "nothing has happened to my old car", "Nothing's happened to my old car."],
  ["a restart at a word the sentence repeats", "I need a white hat, not I need a white hat, not a black one", "I need a white hat, not a black one."],
  ["a first try put right", "I can I can't swim", "I can't swim."],
  ["a word that sounds like no", "know but my throat hurts a little", "No, but my throat hurts a little."],
  ["an ordinary word missing", "The air conditioner in my doesn't work", "The air conditioner in my room doesn't work."],
])("passes %s", (_name, heard, reference) => {
  expect(slips(heard, reference)).toEqual([]);
  expect(scoreShadow(heard, reference).passed).toBe(true);
});

describe("the library", () => {
  const lessons: Lesson[] = JSON.parse(readFileSync(`${import.meta.dirname}/../../../api/internal/library/seed.json`, "utf8"));
  const sentences = lessons.flatMap((lesson) => lesson.sentences.map((sentence) => sentence.text));
  const NEGATIVE = /\b(?:not|no|never|nothing|without|hardly)\b|n['’]t\b/gi;

  it("passes every sentence said right", () => {
    for (const text of sentences) expect(scoreShadow(text, text), text).toMatchObject({ score: 100, passed: true, negationSlips: [] });
  });

  it("fails every sentence without one of its negative words", () => {
    const dropped = sentences.flatMap((text) =>
      [...text.matchAll(NEGATIVE)].map((found) => [text, text.slice(0, found.index) + text.slice(found.index + found[0].length)]),
    );
    expect(dropped.length).toBeGreaterThan(20);
    for (const [text, heard] of dropped) expect(scoreShadow(heard, text).passed, heard).toBe(false);
  });

  it("fails every sentence with a negative word added", () => {
    for (const text of sentences) {
      const words = text.split(" ");
      for (let at = 0; at <= words.length; at++) {
        const heard = [...words.slice(0, at), "never", ...words.slice(at)].join(" ");
        if (!/never never/i.test(heard)) expect(scoreShadow(heard, text).passed, heard).toBe(false);
      }
    }
  });
});
