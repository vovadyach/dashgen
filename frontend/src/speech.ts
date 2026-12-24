import { QUESTION_MAX_LENGTH } from "@dashgen/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The browser's own speech recognition, which turns what a visitor says into
 * the question's text, for free and with no call to the backend (ADR-0025).
 * TypeScript's DOM types have its events but not the recognizer itself, so
 * these are the parts the page uses.
 */
export interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
}

type RecognizerClass = new () => Recognizer;

declare global {
  interface Window {
    SpeechRecognition?: RecognizerClass;
    // Chrome's and Safari's name for it.
    webkitSpeechRecognition?: RecognizerClass;
  }
}

/** The browser's recognizer, or undefined where there's none, as in Firefox. */
function recognizerClass(): RecognizerClass | undefined {
  return window.SpeechRecognition ?? window.webkitSpeechRecognition;
}

/** What was heard so far, from every result's best guess, as one line, cut to a question's limit. */
export function heard(results: SpeechRecognitionResultList): string {
  return Array.from(results, (result) => result[0]?.transcript ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, QUESTION_MAX_LENGTH);
}

/** Why listening failed, in words for the visitor, or undefined when the page stopped it. */
export function speechProblem(error: string): string | undefined {
  switch (error) {
    case "aborted":
      return undefined;
    case "no-speech":
      return "No words heard. Try again, or type your question.";
    case "not-allowed":
      return "The microphone is blocked. Allow it for this site in your browser, or type your question.";
    case "service-not-allowed":
      return "Speech to text is turned off in this browser. Type your question instead.";
    case "audio-capture":
      return "No microphone found. Type your question instead.";
    case "network":
      return "Your browser couldn't reach its speech service. Type your question instead.";
    default:
      return "Speech didn't work this time. Type your question instead.";
  }
}

export interface Dictation {
  /** The browser can turn speech into text. Without it, the page shows no mic. */
  supported: boolean;
  listening: boolean;
  /** Why the last try failed, in words for the visitor. */
  problem: string | undefined;
  /** Empties the box and listens for one question, so each try starts over. Each word heard calls `onText` with what was said so far. */
  start: () => void;
  /** Stops listening. The words already in the box stay, and nothing heard later changes them. */
  stop: () => void;
}

/**
 * Turns speech into the question's text. It never asks the question: the
 * visitor reads it first, since each question uses one of the day's.
 */
export function useDictation(callbacks: {
  /** What was said so far, as the box's whole text. */
  onText: (text: string) => void;
  /** The browser stopped at a pause, having heard words. */
  onHeard: () => void;
}): Dictation {
  const [supported] = useState(() => recognizerClass() !== undefined);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string>();
  const current = useRef<Recognizer>(null);
  // The latest callbacks, so a recognizer started earlier still calls them.
  const latest = useRef(callbacks);
  useEffect(() => {
    latest.current = callbacks;
  });

  const stop = useCallback(() => {
    setProblem(undefined);
    const recognizer = current.current;
    if (!recognizer) return;
    current.current = null;
    // A late result, error or end would otherwise still change the box.
    recognizer.onresult = null;
    recognizer.onerror = null;
    recognizer.onend = null;
    recognizer.abort();
    setListening(false);
  }, []);

  const start = useCallback(() => {
    const Recognition = recognizerClass();
    if (!Recognition) return;
    stop();
    const recognizer = new Recognition();
    // DashGen answers questions in English.
    recognizer.lang = "en-US";
    // One question, so the browser stops at the first pause.
    recognizer.continuous = false;
    // Words show as they're heard, not only after the pause.
    recognizer.interimResults = true;
    recognizer.maxAlternatives = 1;
    // Whether this try heard any words, or already said what went wrong.
    let words = false;
    let failed = false;
    recognizer.onresult = (event) => {
      const text = heard(event.results);
      if (text !== "") words = true;
      latest.current.onText(text);
    };
    recognizer.onerror = (event) => {
      failed = true;
      setProblem(speechProblem(event.error));
    };
    // Always last, after an error too.
    recognizer.onend = () => {
      if (current.current !== recognizer) return;
      current.current = null;
      setListening(false);
      if (words) latest.current.onHeard();
      // The browser can stop with no words and no error, as after a "hmm",
      // which its speech service drops: the empty box needs a reason.
      else if (!failed) setProblem(speechProblem("no-speech"));
    };
    current.current = recognizer;
    try {
      recognizer.start();
    } catch {
      // The browser refused to start, as when another recognizer is on.
      current.current = null;
      setProblem(speechProblem("start"));
      return;
    }
    latest.current.onText("");
    setListening(true);
  }, [stop]);

  // A recognizer left on would keep the microphone after the box is gone.
  useEffect(() => stop, [stop]);

  return { supported, listening, problem, start, stop };
}
