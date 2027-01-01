import { describe, expect, it } from "vitest";

import { blankMatches, diffSpoken, diffWords, endingHints } from "./dictation";
import { scoreShadow } from "./shadowScore";

const typedRight = (typed: string, reference: string) => diffWords(typed, reference).every((entry) => entry.kind === "correct");

// Heard, then the sentence. Each pair is the same words in another written form.
const SAME: [heard: string, reference: string][] = [
  ["I'm from Vietnam", "I am from Vietnam."],
  ["I am from Vietnam", "I’m from Vietnam."],
  ["I do not know", "I don't know."],
  ["I don't know", "I do not know."],
  ["ok", "Okay."],
  ["Okay", "OK!"],
  ["mister Smith", "Mr. Smith"],
  ["Mr. Smith", "Mister Smith"],
  ["I cannot swim", "I can't swim."],
  ["I can't swim", "I can not swim."],
  ["I will not go", "I won't go."],
  ["we have met", "We've met."],
  ["they're here", "They are here."],
  ["it will rain", "It'll rain."],
  ["let us go together", "Let's go together."],
  ["alright we'll start", "All right, we will start."],
  ["I'm going to pick it up", "I'm gonna pick it up."],
  ["you're gonna be late", "You are going to be late."],
  ["my father is a Dr", "My father is a doctor."],
  ["the second St on the right", "The second street on the right."],
  ["the city centre", "The city center."],
  ["my favourite animal", "My favorite animal."],
];

// The reference settles what 's and 'd stand for.
const SETTLED: [heard: string, reference: string][] = [
  ["it is seven o'clock", "It's seven o'clock."],
  ["he is worried", "He's worried."],
  ["he is not here", "He's not here."],
  ["my name's Lan", "My name is Lan."],
  ["there has been a mistake", "There's been a mistake."],
  ["she's already gone home", "She has already gone home."],
  ["I would like a coffee", "I'd like a coffee."],
  ["I'd like a coffee", "I would like a coffee."],
  ["they would never leave", "They'd never leave."],
  ["you had better go", "You'd better go."],
  ["I would help you", "I'd help you."],
  ["how is it going", "How's it going?"],
  ["Huong's agreed to answer", "Huong has agreed to answer."],
  ["the left side's stopped working", "The left side has stopped working."],
  ["she's finished", "She has finished."],
  ["I'd finished", "I had finished."],
  ["he's broken the window", "He has broken the window."],
  ["no it is not", "No, it's not."],
  ["what is it like", "What's it like?"],
  ["what is it like in Hanoi", "What's it like in Hanoi?"],
  ["where is he from", "Where's he from?"],
  ["how is she today", "How's she today?"],
  ["who is that girl", "Who's that girl?"],
  ["what is this called", "What's this called?"],
  ["she's visited Hanoi", "She has visited Hanoi."],
  ["he's learned English", "He has learned English."],
  ["I had finished my homework", "I'd finished my homework."],
  ["she had lost her keys", "She'd lost her keys."],
  ["I would work here", "I'd work here."],
];

describe("speech", () => {
  it.each([...SAME, ...SETTLED])("scores %j as said right for %j", (heard, reference) => {
    const exact = scoreShadow(reference, reference);
    expect(scoreShadow(heard, reference)).toEqual(exact);
    expect(exact.score).toBe(100);
  });

  it("keeps the lesson's own words, and the wrong word beside an equivalent one", () => {
    expect(diffSpoken("I'm from Japan ok", "I am from Vietnam, okay?")).toEqual([
      { kind: "correct", word: "I", written: "I" },
      { kind: "correct", word: "am", written: "am" },
      { kind: "correct", word: "from", written: "from" },
      { kind: "replaced", word: "Vietnam", written: "Vietnam", typed: "japan" },
      { kind: "correct", word: "okay", written: "okay" },
    ]);
  });

  it.each([
    ["a possessive", "this is Anna is book", "This is Anna's book."],
    ["a possessive of a contracting word", "one month is rent", "One month's rent."],
    ["a noun whose 's is unclear", "everyone is here", "Everyone's here."],
    ["has read as is", "there is been a mistake", "There's been a mistake."],
    ["is read as has", "he has worried", "He's worried."],
    ["has for owning", "my sister's a black cat", "My sister has a black cat."],
    ["an unclear participle", "he is finished", "He's finished."],
    ["an unclear participle read as has", "he has gone", "He's gone."],
    ["had read as would", "you would better go", "You'd better go."],
    ["would read as had", "I had like a coffee", "I'd like a coffee."],
    ["an unclear 'd", "I would put it here", "I'd put it here."],
    ["had for owning", "how long you'd it", "How long you had it?"],
    ["a word without its apostrophe", "were here", "We are here."],
    ["a pronoun without its apostrophe", "it is color", "Its color."],
    ["letting someone", "let's know", "Let us know."],
    ["going somewhere", "we're gonna the bank", "We're going to the bank."],
    ["a saint", "street Mary", "St. Mary"],
    ["the Drive of an address", "Ocean doctor", "Ocean Dr."],
    ["can't across two sentences", "I can't today", "I can. Not today."],
    ["isn't across a dash", "it isn't bad", "It is — not bad."],
    ["alright across two sentences", "that's alright turn left", "That's all. Right, turn left."],
    ["an unclear irregular participle", "it is cost me a lot", "It's cost me a lot."],
    ["an unclear participle after an adverb", "he is completely finished", "He's completely finished."],
    ["is for does", "what is he want", "What's he want?"],
    ["is for does before like", "what is he like to eat", "What's he like to eat?"],
    ["is for does before an unlisted verb", "when is it end", "When's it end?"],
    ["had for would before a verb in -ed", "I had succeed", "I'd succeed."],
    ["a question with has", "where is he gone", "Where's he gone?"],
    ["a place after going to", "I'm gonna work now", "I'm going to work now."],
    ["has for owning a noun in -ed", "he's speed", "He has speed."],
    ["has for owning, before a participle", "she's limited time", "She has limited time."],
    ["has for owning something broken", "it's broken windows", "It has broken windows."],
    ["can for can't", "I can swim", "I can't swim."],
    ["can't for can", "I can't swim", "I can swim."],
    ["do for don't", "I do know", "I don't know."],
    ["a missed word", "I'm Vietnam", "I'm from Vietnam."],
    ["a missed half", "I from Vietnam", "I am from Vietnam."],
    ["a wrong word", "I'm from Japan", "I'm from Vietnam."],
  ])("scores %s as before", (_name, heard, reference) => {
    expect(diffSpoken(heard, reference)).toEqual(diffWords(heard, reference));
    expect(scoreShadow(heard, reference).score).toBeLessThan(100);
  });
});

describe("typing", () => {
  it.each(SAME)("still marks %j wrong for %j", (typed, reference) => {
    expect(typedRight(typed, reference)).toBe(false);
  });

  it("marks I'm for I am, and I am for I'm, word by word as it always did", () => {
    expect(diffWords("I'm from Vietnam", "I am from Vietnam.")).toEqual([
      { kind: "replaced", word: "I", written: "I", typed: "im" },
      { kind: "missed", word: "am", written: "am" },
      { kind: "correct", word: "from", written: "from" },
      { kind: "correct", word: "Vietnam", written: "Vietnam" },
    ]);
    const expanded = diffWords("I am from Vietnam", "I'm from Vietnam.");
    expect(expanded.map((entry) => entry.kind)).toEqual(["replaced", "extra", "correct", "correct"]);
    expect(endingHints(expanded)).toEqual([]);
    expect(blankMatches("ok", "okay")).toBe(false);
  });
});
