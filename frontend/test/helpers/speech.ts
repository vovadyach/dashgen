import type { Recognizer } from "../../src/speech.ts";

/**
 * The browser's speech recognition, which jsdom doesn't have, played by the
 * test: `hear()` gives what the visitor has said so far, `fail()` an error,
 * and `end()` the pause after which the browser stops listening.
 */
export class FakeSpeechRecognition implements Recognizer {
  /** Every recognizer the page has made, newest last. */
  static made: FakeSpeechRecognition[] = [];

  lang = "";
  continuous = true;
  interimResults = false;
  maxAlternatives = 0;
  onresult: Recognizer["onresult"] = null;
  onerror: Recognizer["onerror"] = null;
  onend: Recognizer["onend"] = null;
  started = false;
  aborted = false;

  constructor() {
    FakeSpeechRecognition.made.push(this);
  }

  start() {
    this.started = true;
  }

  abort() {
    this.aborted = true;
  }

  /** The browser's guesses so far, one result per phrase, as it sends them while the visitor talks. */
  hear(...phrases: string[]) {
    const results = phrases.map((transcript) => [{ transcript }]);
    this.onresult?.({ results } as unknown as SpeechRecognitionEvent);
  }

  /** An error, then the end, as the browser sends them. */
  fail(error: SpeechRecognitionErrorCode) {
    this.onerror?.({ error } as SpeechRecognitionErrorEvent);
    this.end();
  }

  end() {
    this.onend?.();
  }
}

/** The recognizer the page made last. */
export function lastRecognizer(): FakeSpeechRecognition {
  const recognizer = FakeSpeechRecognition.made.at(-1);
  if (!recognizer) throw new Error("The page made no recognizer");
  return recognizer;
}
