// ponytail: 180 WPM is a heuristic rate-one mapping; speech engines vary, so tune this constant if calibration changes.
const WPM_AT_RATE_ONE = 180;

let current: SpeechSynthesisUtterance | null = null;

// macOS lists these English novelty voices, which are no model to shadow.
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;

// Read at each speak: browsers load their voices asynchronously, so the list starts empty.
function englishVoices(): SpeechSynthesisVoice[] {
  const voices = window.speechSynthesis.getVoices?.() ?? [];
  return voices.filter((voice) => /^en[-_](US|GB)/i.test(voice.lang) && !NOVELTY.test(voice.name));
}

// A voice slot for a lesson's sentence: lessons rotate through the device's English voices, and a
// dialogue's speaker B takes the voice after speaker A's.
export function voiceSlot(lessonId: string, speaker?: "A" | "B"): number {
  let slot = speaker === "B" ? 1 : 0;
  for (let i = 0; i < lessonId.length; i++) {
    slot += lessonId.charCodeAt(i);
  }
  return slot;
}

// Read at render: tests remove the speech globals mid-test.
export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

// A voice slot picks among the device's English voices; without one, or with no such voice loaded,
// the browser's default en-US voice speaks.
// onEnd, onError and onWord run only if this utterance is still current, so a cancelled or
// superseded utterance's late events (including its "interrupted"/"canceled" error) stay silent.
export function speak(
  text: string,
  targetWpm: number,
  speed: number,
  options: { onEnd?: () => void; onError?: () => void; onWord?: (charIndex: number) => void; voice?: number } = {},
): SpeechSynthesisUtterance {
  current = null;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  const voices = options.voice === undefined ? [] : englishVoices();
  if (voices.length > 0) {
    utterance.voice = voices[options.voice! % voices.length];
    utterance.lang = utterance.voice.lang;
  }
  // The 0.4 floor (72 WPM) sits below the slowest seed lesson (80 WPM); 0.4 * 0.5x stays above the 0.1 speech minimum.
  utterance.rate = Math.min(2, Math.max(0.4, targetWpm / WPM_AT_RATE_ONE)) * speed;
  utterance.onend = () => {
    if (current !== utterance) {
      return;
    }
    current = null;
    options.onEnd?.();
  };
  utterance.onerror = () => {
    if (current !== utterance) {
      return;
    }
    current = null;
    options.onError?.();
  };
  utterance.onboundary = (event) => {
    if (event.name === "word" && current === utterance) {
      options.onWord?.(event.charIndex);
    }
  };
  current = utterance;
  window.speechSynthesis.speak(utterance);
  return utterance;
}

// Asks for the voice list early, so it has loaded by the first Listen.
if (speechSupported()) {
  window.speechSynthesis.getVoices?.();
}

// Without an argument, stops any speech; with one, stops only if that utterance is still current.
export function stopSpeaking(utterance?: SpeechSynthesisUtterance | null): void {
  if (utterance !== undefined && utterance !== current) {
    return;
  }
  current = null;
  window.speechSynthesis.cancel();
}
