import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { DEMO_VIDEO_URL } from "../src/demo.ts";

// From disk, by path. Through a function: Vite turns a plain
// new URL("…", import.meta.url) into an asset's URL.
const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url).pathname, "utf8");
const readme = read("../../README.md");

/** GitHub's anchor for a heading: lowercase, punctuation dropped, spaces as hyphens. */
const anchor = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\w\- ]/g, "")
    .replaceAll(" ", "-");

describe("the demo video link", () => {
  it("goes to a heading of the README, whose section holds the video", () => {
    const target = new URL(DEMO_VIDEO_URL).hash.slice(1);
    // Each section: its heading's anchor, and its text up to the next heading.
    const sections = readme
      .split(/^## /m)
      .slice(1)
      .map((section) => {
        const [heading = "", ...text] = section.split("\n");
        return { anchor: anchor(heading), text: text.join("\n") };
      });
    const demo = sections.find((section) => section.anchor === target);

    expect(demo, `no README section for #${target}`).toBeDefined();
    // GitHub plays an uploaded video given its link on a line of its own.
    expect(demo?.text).toMatch(
      /^https:\/\/github\.com\/user-attachments\/assets\/[\da-f-]{36}$/m,
    );
  });
});
