import { describe, expect, it } from "vitest";
import {
  addStep,
  parseSteps,
  tickStep,
  withoutSteps,
} from "../src/client/plan/steps.js";

// The same text as in backend/tests/test_plan_calendar.py: both sides have to agree.
const details = `Second post of the series.

- [x] Copy the **draft** into the blog repo
* [ ] Add the [diagram](https://example.com/d.png), or drop \`its\` line
  1. [X] Nested and numbered
- [] Not a step
- [ ]
- plain item

\`\`\`
- [ ] an example
\`\`\`
+ [ ] Build and deploy
`;

describe("the steps of a task", () => {
  it("are the checkbox lines of its details", () => {
    expect(
      parseSteps(details).map(({ text, done, line }) => [text, done, line]),
    ).toEqual([
      ["Copy the draft into the blog repo", true, 2],
      ["Add the diagram, or drop its line", false, 3],
      ["Nested and numbered", true, 4],
      ["Build and deploy", false, 12],
    ]);
    expect(parseSteps("")).toEqual([]);
  });

  it("are ticked off without touching anything else", () => {
    const ticked = tickStep(details, 3, true);
    expect(ticked.split("\n")[3]).toBe(
      "* [x] Add the [diagram](https://example.com/d.png), or drop `its` line",
    );
    expect(tickStep(ticked, 3, false)).toBe(details);
    expect(tickStep("- [ ] Pay $1 & more\r\n- [ ] Next\r", 0, true)).toBe(
      "- [x] Pay $1 & more\r\n- [ ] Next\r",
    );
  });

  it("are added after the last one, or at the end", () => {
    expect(addStep("- [ ] One\n\nA note.", " Two ")).toBe(
      "- [ ] One\n- [ ] Two\n\nA note.",
    );
    expect(addStep("A note.\n", "One")).toBe("A note.\n\n- [ ] One");
    expect(addStep("", "One")).toBe("- [ ] One");
  });

  it("leave the notes behind, and take their own heading along", () => {
    expect(
      withoutSteps(
        "Why.\n\n## Steps\n\n- [ ] One\n- [x] Two\n\n## Links\n\n- a link\n- [ ] Three",
      ),
    ).toBe("Why.\n\n## Links\n\n- a link");
    expect(withoutSteps("# Title\n\nText")).toBe("# Title\n\nText");
    expect(withoutSteps("- [ ] One")).toBe("");
  });
});
