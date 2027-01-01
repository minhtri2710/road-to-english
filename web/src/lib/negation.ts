import { diffSpoken, type WordDiff } from "./dictation";
import { cardWord } from "./words";

const NEGATIVE_WORDS = [
  ..."not cannot never no none nothing nobody nowhere neither nor without hardly barely scarcely rarely seldom nobody's nothing's ain't".split(" "),
  ..."do does did is are was were have has had could would should must might ought need ca wo sha".split(" ").flatMap((verb) => [`${verb}n't`, `${verb}n't've`]),
];
// By diff token, which has no apostrophe ("cant"), to the word as it is written ("can't").
const NEGATIVES = new Map(NEGATIVE_WORDS.map((word) => [cardWord(word), word]));

// Words that sound like a negative one, so hearing either means the learner said the other right.
const SOUND_ALIKE = new Set(["no=know", "know=no", "not=knot", "knot=not"]);

// A negative word of the sentence that was not heard, or one heard that the sentence does not have.
export interface NegationSlip {
  kind: "missing" | "extra";
  word: string;
  entry: WordDiff;
}

// Where what was heard (as `diff` compares it) is negative and the sentence is not, or the other way
// round. A learner who starts over ("I can't, I can't swim") adds nothing: without the repeat, every
// right word is still there.
export function negationSlips(diff: WordDiff[], heard: string, reference: string): NegationSlip[] {
  const slips = slipsIn(diff);
  if (!slips.some((slip) => slip.kind === "extra")) return slips;
  const once = diffSpoken(withoutRepeats(heard), reference);
  const right = (entries: WordDiff[]) => entries.filter((entry) => entry.kind === "correct").length;
  return slipsIn(once).length === 0 && right(once) >= right(diff) ? [] : slips;
}

// "I can't um I can't swim" -> "I can't swim": words said again at once, with no more than a filler
// between, as any other word there can carry the meaning ("I do not do that").
function withoutRepeats(heard: string): string {
  const once = heard.replace(/[.,!?;…]+(?=\s|$)/g, "").replace(/(?<!\S)(\S+(?:\s+\S+)*?)(?:\s+(?:(?:um|uh|er|erm|ah|hmm)\s+)*\1)+(?!\S)/gi, "$1");
  return once === heard ? once : withoutRepeats(once);
}

// Each stretch of wrong words between right ones is judged by itself, so two negatives in a sentence
// never make up for each other, while "could not" for "can't" stays an ordinary wrong word.
function slipsIn(diff: WordDiff[]): NegationSlip[] {
  const slips: NegationSlip[] = [];
  let missing: NegationSlip[] = [];
  let extra: NegationSlip[] = [];
  const endStretch = () => {
    if (missing.length !== extra.length) slips.push(...(missing.length > extra.length ? missing : extra));
    missing = [];
    extra = [];
  };
  for (const entry of diff) {
    if (entry.kind === "correct") {
      endStretch();
    } else if (entry.kind !== "replaced" || !SOUND_ALIKE.has(`${cardWord(entry.word)}=${entry.typed}`)) {
      const wanted = entry.kind !== "extra" && NEGATIVES.has(cardWord(entry.word));
      const got = entry.kind === "missed" ? undefined : NEGATIVES.get(entry.typed);
      if (wanted && !got) missing.push({ kind: "missing", word: entry.word, entry });
      if (got && !wanted) extra.push({ kind: "extra", word: got, entry });
    }
  }
  endStretch();
  return slips;
}
