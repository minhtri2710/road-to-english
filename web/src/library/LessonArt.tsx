// A small drawing of each library lesson's topic, on a 48-unit grid in the level's color: outlines, then the
// shapes that take a soft fill.
const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const box = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}z`;

type Art = { line?: string; shape: string };

const ART: Record<string, Art> = {
  // A1
  "about-me": { shape: box(5, 11, 38, 27, 4), line: circle(16, 21, 4) + "M9 32c1-4 4-6 7-6s6 2 7 6M29 19h8M29 25h8M29 31h5" },
  "my-family": { shape: circle(14, 14, 5) + circle(34, 14, 5) + circle(24, 25, 4), line: "M5 38c0-10 4-14 9-14 2 0 3 .5 4 1M43 38c0-10-4-14-9-14-2 0-3 .5-4 1M16 41c0-6 3-8 8-8s8 2 8 8" },
  "numbers-and-time": { shape: circle(24, 24, 18), line: "M24 13v11l7 5M24 6v3M24 39v3M6 24h3M39 24h3" },
  "my-home": { shape: "M11 20v20h26V20L24 9z", line: "M6 24L24 8l18 16M20 40V29h8v11M31 13V8h4v9" },
  "weather-and-clothes": { shape: "M16 40h19a7.5 7.5 0 0 0 1-15 10.5 10.5 0 0 0-20-1 8 8 0 0 0 0 16z", line: "M10 22a8 8 0 1 1 14-7M17 4v2M5 17h2M8 8l1.5 1.5M27 7l-1.5 1.5" },
  "at-school": { shape: "M4 19l20-9 20 9-20 9z", line: "M12 23v10c3 5 21 5 24 0V23M44 19v13" },
  "my-day-off": { shape: "M7 23a17 15 0 0 1 34 0z", line: "M24 6v34M18 23c0-7 2-12 6-15 4 3 6 8 6 15M12 40h24" },
  "pets-and-animals": { shape: circle(10, 21, 4) + circle(19, 12, 4) + circle(30, 12, 4) + circle(38, 21, 4) + "M24 22c-6 0-11 7-11 12 0 4 4 6 11 6s11-2 11-6c0-5-5-12-11-12z" },
  "how-i-feel": { shape: circle(24, 24, 18), line: "M15 28c2 5 5 7 9 7s7-2 9-7M18 18v3M30 18v3" },
  "my-town": { shape: "M19 40V8h13v32z", line: "M4 40h40M8 40V20h11M32 24h9v16M13 26h1M13 32h1M25 15h1M25 22h1M25 29h1M36 30h1" },
  "at-the-market": { shape: "M5 21h38l-5 20H10z", line: "M13 21L20 8M35 21L28 8M18 27v8M24 27v8M30 27v8" },
  "a-new-neighbor": { shape: box(12, 6, 24, 35, 2), line: "M6 41h36M20 13h8M31 24v3" + circle(24, 21, 3) + "M18 33c1-4 3-5 6-5s5 1 6 5" },
  // A2
  "greetings-basics": { shape: "M7 8h21a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3H16l-7 6v-6H7a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3z", line: "M36 18h5a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3h-1v6l-7-6h-9a3 3 0 0 1-3-3M12 17.5h.01M17.5 17.5h.01M23 17.5h.01" },
  "shopping-basics": { shape: "M10 16h28l3 25H7z", line: "M17 22v-8a7 7 0 0 1 14 0v8" },
  "food-and-drinks": { shape: "M8 20h26v11a10 10 0 0 1-10 10h-6A10 10 0 0 1 8 31z", line: "M34 23h2a5 5 0 0 1 0 10h-2M16 14c-2-3 2-4 0-7M26 14c-2-3 2-4 0-7" },
  "asking-directions": { shape: "M24 43S9 31 9 19a15 15 0 0 1 30 0c0 12-15 24-15 24z", line: circle(24, 19, 5) },
  "making-plans": { shape: box(7, 10, 34, 31, 4), line: "M7 19h34M16 6v8M32 6v8M17 30l5 5 9-10" },
  "getting-around": { shape: box(7, 8, 34, 29, 5), line: "M7 25h34M24 8v17M13 37v4M35 37v4M13 31h2M33 31h2" },
  "birthdays-and-parties": { shape: "M8 41V28a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v13z", line: "M4 41h40M8 32c4 3 7 3 11 0 3 3 7 3 10 0 4 3 7 3 11 0M24 24v-8M24 11c-3-2 0-4 0-7 0 3 3 5 0 7z" },
  "final-sounds-t-k-s-z": { shape: "M4 24c6-8 12-11 16-11 2 0 3 1 4 1s2-1 4-1c4 0 10 3 16 11-6 8-12 12-20 12S10 32 4 24z", line: "M4 24c8-2 13-2 20-1 7-1 12-1 20 1-8 3-13 4-20 4S12 27 4 24" },
  "past-tense-ed-endings": { shape: circle(26, 24, 11), line: "M12 14a17 17 0 1 1-2.5 14M9 7v9h9M26 17v7l5 3" },
  "at-the-restaurant": { shape: circle(24, 25, 11), line: circle(24, 25, 5) + "M5 8v8a3 3 0 0 0 6 0V8M8 8v32M43 40V8c-4 2-5 8-5 15h5" },
  "at-the-hotel": { shape: "M20 34V23h17a6 6 0 0 1 6 6v5z", line: "M5 11v29M5 34h38v6" + circle(12.5, 27, 3.5) },
  "at-the-pharmacy": { shape: box(12, 16, 24, 27, 4), line: box(16, 6, 16, 6, 2) + "M18 12v4M30 12v4M24 23v12M18 29h12" },
  "a-lost-phone": { shape: box(9, 5, 20, 36, 4), line: "M17 36h4M36.5 35.5L43 42" + circle(31, 30, 8) },
  // B1
  // REcord and reCORD: the strong beat moves.
  "stress-pairs-nouns-verbs": { shape: circle(17, 14, 8) + circle(31, 34, 8), line: circle(36, 14, 4) + circle(12, 34, 4) },
  "daily-routine": { shape: circle(24, 26, 15), line: "M24 17v9l6 4M11 6l-6 6M37 6l6 6M14 38l-4 5M34 38l4 5" },
  "travel-plans": { shape: box(7, 15, 34, 25, 4), line: "M18 15v-4a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v4M15 15v25M33 15v25" },
  "phone-calls": { shape: "M11 7h7l4 10-5 4a24 24 0 0 0 10 10l4-5 10 4v7a5 5 0 0 1-5 5C20 41 7 28 6 12a5 5 0 0 1 5-5z", line: "M29 7a13 13 0 0 1 12 12M29 14a6 6 0 0 1 5 5" },
  "health-visit": { shape: "M24 41S5 31 5 18a9.5 9.5 0 0 1 19-3 9.5 9.5 0 0 1 19 3c0 13-19 23-19 23z", line: "M11 24h7l3-7 5 12 3-5h8" },
  "renting-an-apartment": { shape: circle(14, 24, 9), line: circle(14, 24, 2.5) + "M23 24h21M36 24v7M43 24v5" },
  "job-interview": { shape: "M10 5h19l9 9v29H10z", line: "M29 5v9h9" + circle(20, 19, 3.5) + "M14 29c1-3 3-4 6-4s5 1 6 4M16 36h16" },
  "hobbies-and-free-time": { shape: "M24 7C13 7 5 14 5 24s8 17 18 17c4 0 4-3 3-5-2-4 1-6 4-6h6c4 0 7-2 7-7 0-10-8-16-19-16z", line: circle(14, 22, 2) + circle(22, 14, 2) + circle(32, 17, 2) + circle(15, 31, 2) },
  "returning-a-product": { shape: "M7 15l17-8 17 8-17 8z", line: "M7 15v19l17 8 17-8V15M24 23v19M29 34h6M31 31l-3 3.5 3 2.5" },
  "keeping-fit": { shape: box(9, 13, 7, 22, 2) + box(32, 13, 7, 22, 2), line: "M16 24h16M4 19v10M44 19v10" },
  "talking-to-a-teacher": { shape: box(5, 6, 38, 23, 2), line: "M12 14h12M12 21h7M31 22l5-9" + circle(15, 36, 3) + circle(33, 36, 3) + "M9 44c1-3 3-4 6-4s5 1 6 4M27 44c1-3 3-4 6-4s5 1 6 4" },
  "asking-for-time-off": { shape: "M12 26a12 12 0 0 1 24 0z", line: "M4 34c4-3 7-3 10 0s7 3 10 0 7-3 10 0 7 3 10 0M10 42c4-3 6-3 9 0s6 3 9 0 6-3 10 0M24 5v4M8 12l3 3M40 12l-3 3" },
  // B2
  "careful-decisions": { shape: "M4 28a5.5 5.5 0 0 0 11 0zM33 28a5.5 5.5 0 0 0 11 0z", line: "M24 7v33M15 40h18M9.5 14h29M9.5 14L4 28M9.5 14L15 28M38.5 14L33 28M38.5 14L44 28" },
  "work-meetings": { shape: "M9 34a15 7 0 1 0 30 0a15 7 0 1 0-30 0z", line: circle(24, 11, 5) + "M15 24c1-4 4-5 9-5s8 1 9 5" + circle(8, 20, 4) + circle(40, 20, 4) },
  "sharing-opinions": { shape: "M7 19v10h8l19 9V10l-19 9z", line: "M15 29l3 12h6l-3-9M39 18a8 8 0 0 1 0 12" },
  "solving-problems": { shape: "M7 14h10a5 5 0 1 1 9 0h10v10a5 5 0 1 1 0 9v9H7z" },
  negotiating: { shape: circle(24, 24, 19), line: "M12 19h23l-6-6M36 29H13l6 6" },
  "giving-feedback": { shape: "M24 12l3 6 6.5.9-4.7 4.5 1.1 6.4L24 26.7l-5.9 3.1 1.1-6.4-4.7-4.5 6.5-.9z", line: "M9 6h30a4 4 0 0 1 4 4v22a4 4 0 0 1-4 4H24l-9 7v-7H9a4 4 0 0 1-4-4V10a4 4 0 0 1 4-4z" },
  "news-and-media": { shape: box(11, 15, 19, 9, 1), line: "M6 9h29v28a4 4 0 0 0 4 4H10a4 4 0 0 1-4-4zM35 18h8v19a4 4 0 0 1-8 0M11 29h19M11 35h19" },
  "presenting-an-idea": { shape: "M18 33c0-5-7-7-7-15a13 13 0 0 1 26 0c0 8-7 10-7 15z", line: "M18 38h12M21 43h6M24 33V22l-4-4M24 22l4-4" },
  "networking-small-talk": { shape: "M4 9h22L15 23z", line: "M15 23v17M8 40h14M31 12h9a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-3l-7 6v-6" },
  "asking-for-a-raise": { shape: box(6, 29, 8, 13, 1) + box(20, 22, 8, 20, 1) + box(34, 15, 8, 27, 1), line: "M6 20L27 6M19 5l8 1-3 8" },
  "caring-for-parents": { shape: "M24 25S14 19 14 12a5 5 0 0 1 10-1.5 5 5 0 0 1 10 1.5c0 7-10 13-10 13z", line: "M4 30h7l7 3h8a3 3 0 0 1 0 6h-8M26 38l12-6a3 3 0 0 1 4 4l-14 7H11l-7-2" },
};

export const hasLessonArt = (id: string) => Object.hasOwn(ART, id);

export function LessonArt({ id, className }: { id: string; className?: string }) {
  const { line, shape } = ART[id]!;
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={shape} fill="currentColor" fillOpacity="0.16" />
      {line && <path d={line} />}
    </svg>
  );
}
