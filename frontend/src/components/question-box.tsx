import { QUESTION_MAX_LENGTH } from "@dashgen/contracts";
import { ArrowUp, Mic, Square } from "lucide-react";
import {
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "../lib/utils.ts";
import { useDictation } from "../speech.ts";
import { Button } from "./ui/button.tsx";
import { Textarea } from "./ui/textarea.tsx";

/** What the page can do with the box: put a question in it, or focus it. */
export interface QuestionBoxHandle {
  /** Puts a question in the box, and focuses it, or with `focus: false`, lets go of focus. */
  show: (question: string, options?: { focus: boolean }) => void;
  focus: () => void;
}

interface Props {
  ref: Ref<QuestionBoxHandle>;
  onAsk: (question: string) => void;
  onStop: () => void;
  /** A question is on its way, so the button stops it instead. */
  busy: boolean;
  /** DashGen is offline, so the box is off. Stop still works. */
  offline: boolean;
}

export function QuestionBox({ ref, onAsk, onStop, busy, offline }: Props) {
  // The text lives here, not in the page, so typing redraws only the box,
  // not the chart, the steps and the watchlist with it.
  const [question, setQuestion] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  // When speech ends with words, the focus goes from the mic to the box, so
  // Enter asks, rather than pressing the mic again, which would empty the
  // box. Not on a touch screen, where the box's keyboard would cover the page.
  const focusBox = () => {
    const element = box.current;
    if (!element || matchMedia("(pointer: coarse)").matches) return;
    element.focus();
    element.setSelectionRange(element.value.length, element.value.length);
  };
  // Each click on the mic empties the box, and speech fills it from the start.
  const {
    supported: canSpeak,
    listening,
    problem,
    start: listen,
    stop: stopListening,
  } = useDictation({ onText: setQuestion, onHeard: focusBox });
  useImperativeHandle(
    ref,
    () => ({
      show: (text, { focus } = { focus: true }) => {
        stopListening();
        setQuestion(text);
        if (focus) box.current?.focus();
        else box.current?.blur();
      },
      focus: () => {
        box.current?.focus();
      },
    }),
    [stopListening],
  );
  // Offline, nothing can ask, so the microphone goes off too.
  useEffect(() => {
    if (offline) stopListening();
  }, [offline, stopListening]);
  const trimmed = question.trim();
  // The box grows with the question, up to a few lines, so a long one stays
  // readable, mostly on phones. CSS's field-sizing does the same, but not
  // in every browser yet.
  useLayoutEffect(() => {
    if (box.current) fit(box.current);
  }, [question]);
  // And when its width changes, as when a phone turns sideways, since the
  // same question then takes more or fewer lines.
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let width = element.clientWidth;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      fit(element);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed !== "" && !busy && !offline) {
            stopListening();
            onAsk(trimmed);
          }
        }}
        className="flex items-end gap-2"
      >
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <Textarea
          ref={box}
          id="question"
          rows={1}
          // Enter asks, so a phone's keyboard says Send rather than new line.
          enterKeyHint="send"
          value={question}
          onChange={(event) => {
            // Typing takes over from speech, which would write over it.
            stopListening();
            setQuestion(event.target.value);
          }}
          onKeyDown={(event) => {
            // Enter asks, and Shift+Enter starts a new line.
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          maxLength={QUESTION_MAX_LENGTH}
          disabled={offline}
          placeholder={
            listening
              ? "Listening…"
              : "Show errors for payments-service this week"
          }
          autoComplete="off"
          className="max-h-40 min-h-11 resize-none py-2.5 md:text-base"
        />
        {/* Only where the browser can turn speech into text: Firefox can't. */}
        {canSpeak && (
          <Button
            type="button"
            variant="outline"
            size="lg"
            className={cn(
              "h-11.5 has-[>svg]:px-3.5",
              listening && "border-destructive text-destructive",
            )}
            disabled={offline}
            onClick={() => {
              if (!listening) {
                listen();
                return;
              }
              stopListening();
              if (trimmed !== "") focusBox();
            }}
            aria-label={
              listening ? "Stop listening" : "Speak instead of typing"
            }
            title={listening ? "Stop listening" : "Speak instead of typing"}
          >
            <Mic
              aria-hidden
              className={cn(listening && "motion-safe:animate-pulse")}
            />
          </Button>
        )}
        {/* Separate keys, so React swaps the element: reused, the Stop button
          would turn into Ask while its own click is still running, and the
          browser would then submit the form, asking the question again.
          Both are as tall as the box with one line in it, 46 px, so their
          tops line up with it. */}
        {busy ? (
          <Button
            key="stop"
            type="button"
            variant="outline"
            size="lg"
            className="h-11.5"
            onClick={onStop}
            title="Stop (Esc)"
            aria-keyshortcuts="Escape"
          >
            <Square aria-hidden />
            {/* Only the icon on a phone, so the question gets the room. */}
            <span className="sr-only sm:not-sr-only">Stop</span>
          </Button>
        ) : (
          <Button
            key="ask"
            type="submit"
            size="lg"
            disabled={trimmed === "" || offline}
            className="group h-11.5"
          >
            {/* The arrow nudges up on hover, as if sending. */}
            <ArrowUp
              aria-hidden
              className="motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5"
            />
            <span className="sr-only sm:not-sr-only">Ask</span>
          </Button>
        )}
      </form>
      {/* Always in the page, so a screen reader reads each change. When
        empty, it's out of the flow, so it adds no gap. */}
      <p
        role="status"
        className={cn(
          "text-center text-xs text-balance text-muted-foreground",
          !listening && problem === undefined && "sr-only",
        )}
      >
        {listening
          ? "Listening… Your browser turns your speech into text, and may send it to its maker's servers to do so."
          : problem}
      </p>
    </>
  );
}

/** Makes the box as tall as its text. */
function fit(box: HTMLTextAreaElement) {
  box.style.height = "auto";
  // The height includes the borders, which scrollHeight leaves out. Short by
  // them, one line would overflow and show a scrollbar.
  const borders = box.offsetHeight - box.clientHeight;
  box.style.height = `${String(box.scrollHeight + borders)}px`;
}
