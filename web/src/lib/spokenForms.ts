// Different ways to write the same spoken words, as the recognizer picks one and the lesson another
// ("I'm" and "I am", "ok" and "okay"). Only what is listed here is the same; anything unsure is not.

// A word in lowercase with straight apostrophes, so "we're" is never "were". `breaks` says that
// punctuation follows, which no pair of words spans ("I can. Not today.").
export interface SpokenWord {
  form: string;
  breaks: boolean;
}

const words = (list: string) => new Set(list.split(" "));

// Same in both directions.
const PAIRS: [string, string][] = [
  ["ok", "okay"],
  ["mr", "mister"],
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

// The reference's form, then the heard form. "St." can be "Saint", "Dr." "Drive", and "let us" can
// ask for leave, so these hold in one direction only.
const EQUAL = new Set([
  ...PAIRS.flatMap(([a, b]) => [`${a}=${b}`, `${b}=${a}`]),
  "street=st",
  "doctor=dr",
  "let's=let us",
  "gonna=going to",
]);

// Endings with one meaning, and "'s" and "'d" with two, which the reference has to settle.
const ENDINGS = new Map([
  ["am", "'m"], ["are", "'re"], ["have", "'ve"], ["will", "'ll"], ["is", "'s"], ["has", "'s"], ["would", "'d"], ["had", "'d"],
]);

// Words whose "'s" is never a possessive, and whose "'d" is never "did".
const QUESTION_WORDS = words("what where who how when");
const S_HOSTS = new Set([...words("it he she that there here"), ...QUESTION_WORDS]);
// What follows "is" and not "does" in a question ("Where's he from?", and not "What's he want?").
const AFTER_IS_IT = words("a about an at called for from here in made my now on so the there this today tonight up with your");
const D_HOSTS = words("i you he she it we they that there who");

// Adverbs that stand between "'s" or "'d" and the word that settles it, beside those in -ly.
const ADVERBS = words("all almost already also always both even ever finally just never not now often once only recently since sometimes soon still twice");

// Verbs as "would" and "going to" take them, all different from their participle.
const BARE = words(
  "accept add agree appreciate ask be bring buy call change check choose cook do drink drive eat enjoy expect explain feel find get give go hate have help hope invite join keep know learn leave like live look love make meet mind move need open order pay pick play prefer rather recommend say see send share show sing sit sleep speak spend stand start stay stop study suggest swim take talk teach tell think travel try use visit wait walk want wear win wish work write",
);
// Participles that a subject takes with "has" or "had" alone, or that are no adjective before a noun.
const PARTICIPLES = words("been got had gone done seen taken given eaten told said thought brought bought heard met made written");
const PERFECT = words("been got had");
// The other irregular participles. They can follow "is" too ("it's lost") or describe a noun
// ("broken windows").
const UNSURE = words(
  "arisen awoken beat beaten become begun bent bet bid bitten bled blown bound bred broadcast broken built burnt burst cast caught chosen clung come cost crept cut dealt drawn dreamt driven drunk dug dwelt fallen fed felt fled flown forbidden forecast forgiven forgotten fought found frozen gotten ground grown held hidden hit hung hurt kept knelt knit known laid lain leant leapt learnt led left lent let lit lost meant mistaken misunderstood mown outgrown overcome overslept overtaken paid proven put quit read rebuilt repaid rewritten ridden risen run rung sat sent set sewn shaken shed shone shot shown shrunk shut slain slept slid slit smelt sold sought sown sped spelt spent spilt spit split spoilt spoken spread sprung spun stolen stood struck strung stuck stung stunk sung sunk sunburnt swept swollen sworn swum swung taught thrown thrust torn trodden undergone understood undertaken undone upset wept withdrawn woken won worn wound woven wrung",
);
// Those written like their verb, so "'d" before them can be "would" too ("I'd put it here").
const LIKE_BARE = words(
  "beat become bet bid broadcast burst cast come cost cut forecast hit hurt knit let overcome put quit read run set shed shut slit split spread thrust upset",
);
// Words in -ed that are no participle, or an adjective after "is".
const ED_OTHERS = words("bed bleed exceed feed hundred indeed need proceed red sacred seed shed speed succeed weed worried tired excited interested");
// Participles that often describe what someone has ("she has limited time").
const DESCRIBING = words(
  "added advanced baked bent boiled broken burnt canned colored coloured cut damaged detailed dried dyed experienced fallen fried frozen gifted grilled hidden increased iced known left limited mashed mixed painted pointed proven reduced related repeated roasted scrambled set shared skilled smoked spoken stolen striped swollen talented torn unexpected unlimited unused used worn",
);
// What follows a participle of "has" and no participle that describes a noun.
const AFTER_PARTICIPLE = words(
  "a about after again an at away back before by down for from her here him his in into it its me my off on our out over that the their them there these this those to today together up us with yet you your",
);

// The words after this one, up to the next punctuation and without adverbs.
function clauseAfter(ref: SpokenWord[], index: number): string[] {
  const rest = ref.slice(index);
  const end = rest.findIndex((word) => word.breaks);
  return rest
    .slice(1, end === -1 ? undefined : end + 1)
    .map((word) => word.form)
    .filter((form) => !ADVERBS.has(form) && !form.endsWith("ly"));
}

const maybeParticiple = (form: string) => PARTICIPLES.has(form) || UNSURE.has(form) || (form.endsWith("ed") && !ED_OTHERS.has(form));

// Whether the reference's contraction, with this host and the words after it, can only mean `full`.
function means(host: string, full: string, [next = "", then = "", last = ""]: string[]): boolean {
  switch (full) {
    case "is":
      if (!S_HOSTS.has(host) || maybeParticiple(next)) return false;
      if (!QUESTION_WORDS.has(host) || !["he", "she", "it", "this", "that"].includes(next)) return true;
      if (then === "like") return last !== "to";
      if (host === "who" && (next === "this" || next === "that") && !BARE.has(then) && !maybeParticiple(then)) return true;
      return then === "" || then.endsWith("ing") || AFTER_IS_IT.has(then);
    case "has":
      return S_HOSTS.has(host) && PERFECT.has(next);
    case "would":
      return D_HOSTS.has(host) && BARE.has(next);
    case "had":
      return D_HOSTS.has(host) && (next === "better" || (maybeParticiple(next) && !LIKE_BARE.has(next)));
    default:
      return true;
  }
}

// Whether the reference's own full word can be contracted before these words: "has" and "had" can't
// when they mean owning ("she has a cat", "it has broken windows").
function contracts(full: string, [next = "", then = ""]: string[]): boolean {
  if (full !== "has" && full !== "had") return true;
  if (PARTICIPLES.has(next) || (full === "had" && next === "better")) return true;
  return maybeParticiple(next) && (!DESCRIBING.has(next) || then === "" || then.endsWith("ing") || AFTER_PARTICIPLE.has(then));
}

// The next `count` words as one text; null across punctuation or past the end.
function phrase(from: SpokenWord[], index: number, count: number): string | null {
  const part = from.slice(index, index + count);
  return part.length < count || part.slice(0, -1).some((word) => word.breaks) ? null : part.map((word) => word.form).join(" ");
}

// How many reference and heard words, from these indexes on, are the same words in two written
// forms; null when they are not, or when they are written alike.
export function sameSpoken(ref: SpokenWord[], i: number, heard: SpokenWord[], j: number): [ref: number, heard: number] | null {
  for (const [m, n] of [[1, 1], [1, 2], [2, 1]] as const) {
    const wanted = phrase(ref, i, m);
    const got = phrase(heard, j, n);
    if (wanted === null || got === null) continue;
    if (EQUAL.has(`${wanted}=${got}`)) return [m, n];
    if (n === 2) {
      const [host, full] = got.split(" ");
      if (ENDINGS.has(full) && wanted === host + ENDINGS.get(full) && means(host, full, clauseAfter(ref, i))) return [m, n];
    }
    if (m === 2) {
      const [host, full] = wanted.split(" ");
      if (ENDINGS.has(full) && got === host + ENDINGS.get(full) && contracts(full, clauseAfter(ref, i + 1))) return [m, n];
      if (wanted === "going to" && got === "gonna") {
        const [next] = clauseAfter(ref, i + 1);
        // "Going to work" can be the place.
        if (BARE.has(next) && next !== "work") return [m, n];
      }
    }
  }
  return null;
}
