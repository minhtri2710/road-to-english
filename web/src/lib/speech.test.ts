import { afterEach, describe, expect, it, vi } from "vitest";

import { installSpeechFakes } from "../test/browser";
import { speak, stopSpeaking, voiceSlot } from "./speech";

interface FakeUtterance {
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onboundary: ((event: { name: string; charIndex: number }) => void) | null;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("speech rate", () => {
  it.each([
    [90, 1, 0.5],
    [90, 0.75, 0.375],
    [90, 0.5, 0.25],
    [80, 1, 80 / 180],
    [80, 0.5, 40 / 180],
    [1, 1, 0.4],
    [1, 0.5, 0.2],
    [1000, 1, 2],
    [1000, 0.5, 1],
  ])("clamps %i WPM at speed %s", (wpm, speed, rate) => {
    installSpeechFakes();
    const utterance = speak("Hello", wpm, speed) as unknown as FakeUtterance & { rate: number };
    expect(utterance.rate).toBeCloseTo(rate);
  });
});

describe("speak", () => {
  it("reports word boundaries and ignores other boundary kinds", () => {
    installSpeechFakes();
    const onWord = vi.fn();
    const utterance = speak("Hello there", 180, 1, { onWord }) as unknown as FakeUtterance;
    utterance.onboundary?.({ name: "word", charIndex: 6 });
    utterance.onboundary?.({ name: "sentence", charIndex: 0 });
    expect(onWord.mock.calls).toEqual([[6]]);
  });

  it("calls onEnd from options", () => {
    installSpeechFakes();
    const onEnd = vi.fn();
    const utterance = speak("Hello", 180, 1, { onEnd }) as unknown as FakeUtterance;
    utterance.onend?.();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("ignores boundary and end events of a superseded utterance", () => {
    installSpeechFakes();
    const onWord = vi.fn();
    const onEnd = vi.fn();
    const stale = speak("Hello", 180, 1, { onWord, onEnd }) as unknown as FakeUtterance;
    speak("Bye", 180, 1);
    stale.onboundary?.({ name: "word", charIndex: 0 });
    stale.onend?.();
    expect(onWord).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("reports an error of the current utterance once and then ignores its end", () => {
    installSpeechFakes();
    const onEnd = vi.fn();
    const onError = vi.fn();
    const utterance = speak("Hello", 180, 1, { onEnd, onError }) as unknown as FakeUtterance;
    utterance.onerror?.({ error: "synthesis-failed" });
    utterance.onerror?.({ error: "synthesis-failed" });
    utterance.onend?.();
    expect(onError).toHaveBeenCalledOnce();
    expect(onEnd).not.toHaveBeenCalled();
  });

  it("stays silent on the interrupted or canceled error of a superseded or stopped utterance", () => {
    installSpeechFakes();
    const onError = vi.fn();
    const superseded = speak("Hello", 180, 1, { onError }) as unknown as FakeUtterance;
    speak("Bye", 180, 1);
    superseded.onerror?.({ error: "interrupted" });
    const stopped = speak("Again", 180, 1, { onError }) as unknown as FakeUtterance;
    stopSpeaking();
    stopped.onerror?.({ error: "canceled" });
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("voices", () => {
  const voice = (name: string, lang: string) => ({ name, lang }) as SpeechSynthesisVoice;
  const spokenVoice = (slot?: number) =>
    speak("Hello", 180, 1, { voice: slot }) as unknown as { voice?: SpeechSynthesisVoice; lang: string };

  it("gives speakers A and B different English voices, skipping other languages and novelty voices", () => {
    installSpeechFakes();
    const voices = [voice("Linh", "vi-VN"), voice("Samantha", "en-US"), voice("Bells", "en-US"), voice("Daniel", "en-GB")];
    Object.assign(window.speechSynthesis, { getVoices: () => voices });
    const a = spokenVoice(voiceSlot("at-the-market", "A"));
    const b = spokenVoice(voiceSlot("at-the-market", "B"));
    expect([a.voice?.name, b.voice?.name].sort()).toEqual(["Daniel", "Samantha"]);
    expect(a.lang).toBe(a.voice?.lang);
    expect(spokenVoice(voiceSlot("at-the-market")).voice).toBe(a.voice);
  });

  it("rotates voices between lessons", () => {
    installSpeechFakes();
    const voices = [voice("Samantha", "en-US"), voice("Daniel", "en-GB"), voice("Karen", "en_GB")];
    Object.assign(window.speechSynthesis, { getVoices: () => voices });
    const names = new Set(["lesson-a", "lesson-b", "lesson-c"].map((id) => spokenVoice(voiceSlot(id)).voice?.name));
    expect(names.size).toBe(3);
  });

  it("falls back to the default en-US voice before voices load, with one voice, or without a slot", () => {
    installSpeechFakes();
    expect(spokenVoice(3)).toMatchObject({ lang: "en-US" });
    expect(spokenVoice(3).voice).toBeUndefined();
    let voices: SpeechSynthesisVoice[] = [];
    Object.assign(window.speechSynthesis, { getVoices: () => voices });
    expect(spokenVoice(3).voice).toBeUndefined();
    voices = [voice("Samantha", "en-US")];
    expect(spokenVoice(3).voice?.name).toBe("Samantha");
    expect(spokenVoice(4).voice?.name).toBe("Samantha");
    expect(spokenVoice().voice).toBeUndefined();
  });
});
