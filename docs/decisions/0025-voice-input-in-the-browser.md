# 25. Voice input from the browser's own speech recognition

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

A visitor types each question. Speaking it is faster, mostly on a desktop: a phone's keyboard already has its own mic key. The options were:

- **Who turns speech into text:** the browser's own speech recognition (the Web Speech API); or the page records the audio and the backend sends it to a paid speech-to-text service, like Google's, AWS Transcribe or OpenAI's. Claude takes no audio.
- **What happens to the text:** the page asks it at once, or puts it in the box for the visitor to read and send.

## Decision

- **The browser's own speech recognition.** It costs nothing, needs no dependency and no change to the backend, and adds no new way to use the day's questions: it only fills the box. A paid service would add a provider, its key, a new cost per question, and a new endpoint to protect from abuse.
- **The text goes in the box, never straight to the backend.** Speech to text makes mistakes, like "payments service" for `payments-service`, and each question uses one of the day's 150. The visitor reads it, fixes it if needed, and presses Ask.
- **One question at a time, in English:** `lang` is `en-US`, since DashGen answers in English, and the browser stops listening at the first pause. Words show as they're heard, cut at the question's 300 characters.
- **Each click on the mic empties the box,** and speech fills it from the start: the question just asked, an example, an earlier recording or typed words all go. So a second recording, to fix a wrong word, simply starts over, as in a search box's mic. A spoken command, like "clear", was left out: the browser would type it as words, and the page would have to guess which words are commands.
- **Typing, asking, an example question, or going offline stops listening,** so speech never writes over what the visitor types next.
- **The mic shows only where the browser has speech recognition:** Chrome, Edge and Safari, on desktop and phone. Firefox has none, so it gets no mic, and the box works as before.

## Consequences

- Voice input for $0, in about 200 lines of the page's code, with no new dependency.
- **Privacy:** Chrome sends the audio to Google to turn it into text, Edge to Microsoft, and Safari to Apple unless the device does it itself. DashGen never gets the audio, only the text the visitor sends. The page says so while it listens.
- The words depend on each browser's service, and can't be tested in CI: Chromium's needs Google's servers and a microphone. Tests play the recognizer instead, in jsdom and in the e2e tests, and a check by hand covers the real one.
- A spoken service name has no hyphen, like "payments service". The agent gets the real names from `list_services`, so it should map it, but no eval case covers a spoken name yet.
