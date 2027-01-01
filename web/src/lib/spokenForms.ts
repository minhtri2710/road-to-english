// Different ways to write the same spoken words, as the recognizer picks one and the lesson another
// ("I'm" and "I am", "ok" and "okay"). Only what is listed here is the same; anything unsure is not.
// Forms are lowercase with straight apostrophes, so "we're" is never "were".

const words = (list: string) => new Set(list.split(" "));

// Same in both directions.
const PAIRS: [string, string][] = [
  ["ok", "okay"],
  ["mr", "mister"],
  ["dr", "doctor"],
  ["center", "centre"],
  ["favorite", "favourite"],
  ["alright", "all right"],
  ["can't", "cannot"],
  ["can't", "can not"],
  ["cannot", "can not"],
  ["won't", "will not"],
  ...["do", "does", "did", "is", "are", "was", "were", "have", "has", "had", "could", "would", "should", "must", "need"].map(
    (verb): [string, string] => [`${verb}n't`, `${verb} not`],
  ),
];

// The reference's form, then the heard form. "St." can be "Saint" and "let us" can ask for leave, so
// these hold in one direction only.
const EQUAL = new Set([
  ...PAIRS.flatMap(([a, b]) => [`${a}=${b}`, `${b}=${a}`]),
  "street=st",
  "let's=let us",
  "gonna=going to",
]);

// Endings with one meaning. "'s" and "'d" have two, which the reference has to settle.
const ENDINGS: Record<string, string> = { am: "'m", are: "'re", have: "'ve", will: "'ll", is: "'s", has: "'s", would: "'d", had: "'d" };

// Words whose "'s" is never a possessive, and whose "'d" is never "did".
const S_HOSTS = words("it he she that there here what where who how when");
const D_HOSTS = words("i you he she it we they there who");

// Adverbs that stand between "'s" or "'d" and the word that settles it.
const ADVERBS = words("already also always ever finally just never not only really recently still");

// Verbs as "would" and "going to" take them, all different from their participle.
const BARE = words(
  "be have like love rather prefer hate need want go take leave say do see get give make know think try buy ask tell eat find feel keep bring meet",
);
// Participles that only "has" or "had" puts after a subject; some also follow "is" ("it's done").
const PARTICIPLES = words("been got had gone done seen taken given eaten told said thought brought bought heard met made written");
const PERFECT = words("been got had");
// More irregular participles that can follow both "is" and "has" ("it's lost").
const UNSURE = words(
  "beaten become begun bitten broken built caught chosen come cut drawn driven drunk fallen felt flown forgotten found frozen grown held hidden hit hurt kept known led left lost paid put read ridden run sent set shown slept sold spent split spoken stolen stood sung swum taught thrown understood woken won worn",
);
const ED_ADJECTIVES = words("red indeed worried tired excited interested");

// The first word from index on that is no adverb.
function settling(forms: string[], index: number): string {
  return forms.slice(index).find((form) => !ADVERBS.has(form)) ?? "";
}

// Whether the reference's contraction, with this host and the word after it, can only mean `full`.
function means(host: string, full: string, next: string): boolean {
  switch (full) {
    case "is":
      return S_HOSTS.has(host) && !PARTICIPLES.has(next) && !UNSURE.has(next) && (!next.endsWith("ed") || ED_ADJECTIVES.has(next));
    case "has":
      return S_HOSTS.has(host) && PERFECT.has(next);
    case "would":
      return D_HOSTS.has(host) && BARE.has(next);
    case "had":
      return D_HOSTS.has(host) && (next === "better" || PARTICIPLES.has(next));
    default:
      return true;
  }
}

// Whether the reference's own full word can be contracted before `next`: "has" and "had" can't when
// they mean owning ("she has a cat").
function contracts(full: string, next: string): boolean {
  if (full === "has" || full === "had") return PARTICIPLES.has(next) || (full === "had" && next === "better");
  return true;
}

// How many reference and heard words, from these indexes on, are the same words in two written
// forms; null when they are not, or when they are written alike.
export function sameSpoken(ref: string[], i: number, heard: string[], j: number): [ref: number, heard: number] | null {
  for (const [m, n] of [[1, 1], [1, 2], [2, 1]] as const) {
    if (i + m > ref.length || j + n > heard.length) continue;
    if (EQUAL.has(`${ref.slice(i, i + m).join(" ")}=${heard.slice(j, j + n).join(" ")}`)) return [m, n];
  }
  const heardFull = heard[j + 1];
  if (Object.hasOwn(ENDINGS, heardFull ?? "") && ref[i] === heard[j] + ENDINGS[heardFull] && means(heard[j], heardFull, settling(ref, i + 1))) {
    return [1, 2];
  }
  const full = ref[i + 1];
  if (Object.hasOwn(ENDINGS, full ?? "") && heard[j] === ref[i] + ENDINGS[full] && contracts(full, settling(ref, i + 2))) {
    return [2, 1];
  }
  if (ref[i] === "going" && full === "to" && heard[j] === "gonna" && BARE.has(settling(ref, i + 2))) return [2, 1];
  return null;
}
