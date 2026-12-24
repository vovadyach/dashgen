import { QUESTION_MAX_LENGTH } from "@dashgen/contracts";
import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QUESTION } from "./fixtures/run.ts";
import { FakeSpeechRecognition, lastRecognizer } from "./helpers/speech.ts";
import {
  answerHealth,
  askButton,
  OFFLINE,
  renderPage,
  started,
  stubTheBrowser,
} from "./helpers/page.tsx";

stubTheBrowser();

const questionBox = () =>
  screen.getByLabelText<HTMLTextAreaElement>("Your question");
const micButton = () =>
  screen.getByRole<HTMLButtonElement>("button", {
    name: "Speak instead of typing",
  });
const stopButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Stop listening" });

/** The line under the box that says what speech is doing, read out by a screen reader as it changes. */
function status(): HTMLElement {
  const line = questionBox().closest("form")?.nextElementSibling;
  if (
    !(line instanceof HTMLElement) ||
    line.getAttribute("role") !== "status"
  ) {
    throw new Error("There's no status line under the question box");
  }
  return line;
}

describe("speaking a question", () => {
  beforeEach(() => {
    FakeSpeechRecognition.made = [];
    vi.stubGlobal("webkitSpeechRecognition", FakeSpeechRecognition);
  });

  it("has no mic where the browser can't turn speech into text, as in Firefox", () => {
    vi.stubGlobal("webkitSpeechRecognition", undefined);
    renderPage();
    expect(
      screen.queryByRole("button", { name: "Speak instead of typing" }),
    ).toBeNull();
  });

  it("fills the box as the visitor talks, in English, and waits for Ask", async () => {
    const fetch = started();
    const user = renderPage();
    await user.click(micButton());
    const recognizer = lastRecognizer();
    expect(recognizer.started).toBe(true);
    expect(recognizer.lang).toBe("en-US");
    expect(recognizer.interimResults).toBe(true);
    expect(recognizer.continuous).toBe(false);
    expect(status().textContent).toContain("Listening…");
    expect(status().textContent).toContain(
      "may send it to its maker's servers",
    );

    act(() => {
      recognizer.hear("Show errors for");
    });
    expect(questionBox().value).toBe("Show errors for");
    act(() => {
      recognizer.hear("Show errors for", " payments-service this week");
    });
    expect(questionBox().value).toBe(QUESTION);
    act(() => {
      recognizer.end();
    });
    // Back to the mic, and the question waits for the visitor to read it.
    expect(micButton()).toBeTruthy();
    expect(status().textContent).toBe("");
    expect(fetch).not.toHaveBeenCalled();

    await user.click(askButton());
    expect(fetch).toHaveBeenCalledWith(
      "/api/ask",
      expect.objectContaining({
        body: JSON.stringify({ question: QUESTION }),
      }),
    );
  });

  it("empties the box on each click of the mic, typed words too, so speech starts over", async () => {
    const user = renderPage();
    await user.type(questionBox(), "Show errors for");
    await user.click(micButton());
    expect(questionBox().value).toBe("");
    expect(questionBox().placeholder).toBe("Listening…");
    act(() => {
      lastRecognizer().hear(QUESTION);
    });
    expect(questionBox().value).toBe(QUESTION);
  });

  it("keeps the box as it was when the browser refuses to listen", async () => {
    class Refusing extends FakeSpeechRecognition {
      override start() {
        throw new Error("InvalidStateError");
      }
    }
    vi.stubGlobal("webkitSpeechRecognition", Refusing);
    const user = renderPage();
    await user.type(questionBox(), "Show errors for");
    await user.click(micButton());
    expect(questionBox().value).toBe("Show errors for");
    expect(status().textContent).toBe(
      "Speech didn't work this time. Type your question instead.",
    );
  });

  it("replaces the question just asked", async () => {
    started();
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear(QUESTION);
      lastRecognizer().end();
    });
    await user.click(askButton());
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear("Show latency for checkout-api");
    });
    expect(questionBox().value).toBe("Show latency for checkout-api");
  });

  it("replaces an earlier recording, to try again", async () => {
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear("Show arrows for payment service");
      lastRecognizer().end();
    });
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear(QUESTION);
    });
    expect(questionBox().value).toBe(QUESTION);
  });

  it("stops at a question's limit", async () => {
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear("errors ".repeat(60));
    });
    expect(questionBox().value).toHaveLength(QUESTION_MAX_LENGTH);
  });

  it("stops listening when the visitor types, and keeps their words", async () => {
    const user = renderPage();
    await user.click(micButton());
    const recognizer = lastRecognizer();
    act(() => {
      recognizer.hear("Show errors for payments");
    });
    await user.type(questionBox(), "-service");
    expect(recognizer.aborted).toBe(true);
    expect(micButton()).toBeTruthy();
    // A late guess from the browser changes nothing.
    act(() => {
      recognizer.hear("show arrows for payment service");
    });
    expect(questionBox().value).toBe("Show errors for payments-service");
  });

  it("stops listening on the mic's second click, and keeps what was heard", async () => {
    const user = renderPage();
    await user.click(micButton());
    const recognizer = lastRecognizer();
    act(() => {
      recognizer.hear(QUESTION);
    });
    await user.click(stopButton());
    expect(recognizer.aborted).toBe(true);
    expect(questionBox().value).toBe(QUESTION);
  });

  it("stops listening when the question is asked", async () => {
    started();
    const user = renderPage();
    await user.click(micButton());
    const recognizer = lastRecognizer();
    act(() => {
      recognizer.hear(QUESTION);
    });
    await user.click(askButton());
    expect(recognizer.aborted).toBe(true);
  });

  it("says when the microphone is blocked", async () => {
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().fail("not-allowed");
    });
    expect(status().textContent).toBe(
      "The microphone is blocked. Allow it for this site in your browser, or type your question.",
    );
    expect(micButton()).toBeTruthy();
  });

  it("says when it heard nothing, until the next try", async () => {
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().fail("no-speech");
    });
    expect(status().textContent).toBe(
      "No words heard. Try again, or type your question.",
    );
    await user.click(micButton());
    expect(status().textContent).toContain("Listening…");
  });

  it("says so when the browser stops with no words and no error, as after a 'hmm'", async () => {
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      // Its speech service drops a filler sound, so a guess can be empty.
      lastRecognizer().hear("");
      lastRecognizer().end();
    });
    expect(questionBox().value).toBe("");
    expect(status().textContent).toBe(
      "No words heard. Try again, or type your question.",
    );
  });

  it("says nothing more when words were heard, or the visitor stopped it", async () => {
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear(QUESTION);
      lastRecognizer().end();
    });
    expect(status().textContent).toBe("");
    await user.click(micButton());
    await user.click(stopButton());
    expect(status().textContent).toBe("");
  });

  it("moves the focus to the box when speech ends, so Enter asks rather than pressing the mic again", async () => {
    const fetch = started();
    const user = renderPage();
    await user.click(micButton());
    expect(document.activeElement).toBe(stopButton());
    act(() => {
      lastRecognizer().hear(QUESTION);
      lastRecognizer().end();
    });
    expect(document.activeElement).toBe(questionBox());
    await user.keyboard("{Enter}");
    expect(fetch).toHaveBeenCalledWith(
      "/api/ask",
      expect.objectContaining({
        body: JSON.stringify({ question: QUESTION }),
      }),
    );
  });

  it("moves the focus to the box after Stop listening too, when there are words", async () => {
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear(QUESTION);
    });
    await user.click(stopButton());
    expect(document.activeElement).toBe(questionBox());
  });

  it("leaves the focus on a touch screen, so its keyboard doesn't cover the page", async () => {
    vi.stubGlobal(
      "matchMedia",
      (query: string) =>
        ({
          matches: query === "(pointer: coarse)",
          media: query,
        }) as MediaQueryList,
    );
    const user = renderPage();
    await user.click(micButton());
    act(() => {
      lastRecognizer().hear(QUESTION);
      lastRecognizer().end();
    });
    expect(document.activeElement).not.toBe(questionBox());
  });

  it("turns the mic off while DashGen is offline", async () => {
    answerHealth(503, OFFLINE);
    renderPage();
    await waitFor(() => {
      expect(micButton().disabled).toBe(true);
    });
  });
});
