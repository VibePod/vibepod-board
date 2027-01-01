import type { TaskStep } from "../../shared/types.js";

/**
 * The steps of a task are the checkbox lines of its details, `- [ ] Write the
 * intro`. The server reads them the same way (`backend/vibepod_board/steps.py`).
 */
const stepLine = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s+)(.*\S)(\s*)$/;
const fenceLine = /^\s*(```|~~~)/;
const headingLine = /^#{1,6}\s/;

/** A step and the line of the details it is on. */
export type DetailStep = TaskStep & { line: number };

/** Markdown as plain text: links keep their text, emphasis marks go. */
const plain = (text: string) =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`|~~)/g, "")
    .trim();

export const parseSteps = (details: string): DetailStep[] => {
  const steps: DetailStep[] = [];
  let fence = "";
  details.split("\n").forEach((text, line) => {
    const marker = text.match(fenceLine)?.[1];
    if (marker) {
      // Inside a code block a checkbox is an example, not a step.
      if (!fence) fence = marker;
      else if (fence === marker) fence = "";
      return;
    }
    const step = fence ? null : text.match(stepLine);
    if (step) {
      steps.push({ line, text: plain(step[4] ?? ""), done: step[2] !== " " });
    }
  });
  return steps;
};

/** The details with one step ticked off, or open again. Nothing else changes. */
export const tickStep = (details: string, line: number, done: boolean) => {
  const lines = details.split("\n");
  const step = lines[line]?.match(stepLine);
  if (!step) return details;
  const [, before, , after, text, end] = step;
  lines[line] = `${before}${done ? "x" : " "}${after}${text}${end}`;
  return lines.join("\n");
};

/** The details with a new step after the last one, or at the end. */
export const addStep = (details: string, text: string) => {
  const line = `- [ ] ${text.trim()}`;
  const last = parseSteps(details).at(-1);
  if (last) {
    const lines = details.split("\n");
    lines.splice(last.line + 1, 0, line);
    return lines.join("\n");
  }
  const notes = details.trimEnd();
  return notes ? `${notes}\n\n${line}` : line;
};

/** The details without the steps, and without a heading that only steps stood under. */
export const withoutSteps = (details: string) => {
  const steps = new Set(parseSteps(details).map((step) => step.line));
  const kept: string[] = [];
  let heading = -1;
  let stepsUnderHeading = false;
  let textUnderHeading = false;
  const closeSection = () => {
    if (heading >= 0 && stepsUnderHeading && !textUnderHeading) {
      kept.length = heading;
    }
  };
  details.split("\n").forEach((text, line) => {
    if (headingLine.test(text)) {
      closeSection();
      heading = kept.length;
      stepsUnderHeading = false;
      textUnderHeading = false;
      kept.push(text);
    } else if (steps.has(line)) {
      stepsUnderHeading = true;
    } else {
      if (text.trim()) textUnderHeading = true;
      kept.push(text);
    }
  });
  closeSection();
  return kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};
