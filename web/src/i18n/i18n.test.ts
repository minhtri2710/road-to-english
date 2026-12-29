import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import { getLang, LANG_KEY, setLang, tr } from "./index";
import { vi } from "./vi";

const SRC = `${import.meta.dirname}/..`;

// Keys the code builds at run time, so no string literal holds them.
const BUILT_KEYS = new Set([
  // TodayCard cuts these from the weekday labels with day.label.slice(0, 2).
  ...["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
]);

// The strings an expression can be, as far as they are written in it: both branches of a ? : count.
function writtenStrings(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return writtenStrings(node.expression);
  if (ts.isConditionalExpression(node)) return [...writtenStrings(node.whenTrue), ...writtenStrings(node.whenFalse)];
  return [];
}

// Reads the app's source, without tests and the translations: the strings written in t() and tr() calls with
// their places, and every string literal, since some keys reach t() through a constant.
function readSource() {
  const translated: { key: string; place: string }[] = [];
  const literals = new Set<string>();
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
    (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$|^test\/|^i18n\/vi\//.test(file),
  );
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(`${SRC}/${file}`, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
      if (ts.isStringLiteralLike(node)) literals.add(node.text);
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && /^tr?$/.test(node.expression.text) && node.arguments[0]) {
        const place = `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
        translated.push(...writtenStrings(node.arguments[0]).map((key) => ({ key, place })));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { translated, literals };
}

describe("i18n", () => {
  afterEach(() => setLang("en"));

  it("keeps English as written and fills template holes", () => {
    expect(tr("Sentence {n} of {count}", { n: 2, count: 9 })).toBe("Sentence 2 of 9");
    expect(tr("No such entry")).toBe("No such entry");
  });

  it("switches to Vietnamese, remembers it and sets the document language", () => {
    setLang("vi");
    expect(getLang()).toBe("vi");
    expect(localStorage.getItem(LANG_KEY)).toBe("vi");
    expect(document.documentElement.lang).toBe("vi");
    expect(tr("Library")).toBe(vi["Library"]);
    expect(tr("No such entry")).toBe("No such entry");
    setLang("en");
    expect(localStorage.getItem(LANG_KEY)).toBeNull();
    expect(document.documentElement.lang).toBe("en");
  });

  it("keeps every Vietnamese template's holes", () => {
    for (const [english, vietnamese] of Object.entries(vi)) {
      const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
      expect(holes(vietnamese), english).toEqual(holes(english));
    }
  });

  it("has a Vietnamese entry for every string written in t() or tr()", () => {
    const { translated } = readSource();
    expect(translated.length).toBeGreaterThan(300);
    expect(translated.filter(({ key }) => !Object.hasOwn(vi, key))).toEqual([]);
  });

  it("has no Vietnamese entry the code no longer uses", () => {
    const { literals } = readSource();
    expect(Object.keys(vi).filter((key) => !literals.has(key) && !BUILT_KEYS.has(key))).toEqual([]);
  });
});
