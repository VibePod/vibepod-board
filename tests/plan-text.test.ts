import { describe, expect, it } from "vitest";
import {
  daysOf,
  dueTimeNote,
  isStale,
  parseEntry,
  periodDay,
  spanText,
  startView,
  statusLine,
  taskLabel,
  toGoText,
} from "../src/client/plan/planText.js";
import type { PersonalPlan, PlanTask } from "../src/shared/types.js";

const today = "2027-01-01";

const task = (patch: Partial<PlanTask> = {}): PlanTask => ({
  id: "idea-1",
  key: "FR-11",
  projectId: "project-1",
  title: "Write the talk",
  state: "todo",
  column: "ready",
  labels: [],
  since: today,
  slot: "big3",
  position: 1,
  ...patch,
});

const plan = (patch: Partial<PersonalPlan> = {}): PersonalPlan => ({
  settings: { periodDays: 14, periodEnd: "2027-01-09" },
  today,
  period: { start: "2026-12-27", end: "2027-01-09" },
  week: { start: "2026-12-27", end: "2027-01-02" },
  followingWeek: { start: "2027-01-03", end: "2027-01-09" },
  doneToday: 0,
  doneInPeriod: 0,
  big3: [],
  freeBig3: [1, 2, 3],
  hiddenBig3: [],
  big5: [],
  thisWeek: [],
  nextWeek: [],
  leftOver: [],
  later: [],
  doing: [],
  needsYou: [],
  comingUp: [],
  quick: [],
  ...patch,
});

const daysFromNow = (days: number) => {
  const at = new Date();
  at.setDate(at.getDate() + days);
  return at.toISOString();
};

describe("what a task says about itself", () => {
  it("has its key and its priority", () => {
    expect(taskLabel(task())).toBe("FR-11");
    expect(taskLabel(task({ priority: "A" }))).toBe("FR-11 · A");
  });

  it.each([
    [{ since: "2026-12-20" }, "12 days in BIG 3"],
    [{ since: "2026-12-31" }, "since yesterday"],
    [{ since: today }, "since today"],
    [{ state: "doing", since: "2026-12-20" }, "Doing"],
    [{ state: "doing", column: "pr_ready" }, "PR ready"],
    [{ state: "doing", column: "review" }, "In review"],
    [{ dueAt: daysFromNow(-3) }, "3 days late"],
    [{ state: "doing", dueAt: daysFromNow(-3) }, "Doing, 3 days late"],
    [{ closesAt: daysFromNow(-3) }, "closed"],
  ] as [Partial<PlanTask>, string][])("%o reads %s", (patch, text) => {
    expect(statusLine(task(patch), today).text).toBe(text);
  });

  it("is late once its date has passed", () => {
    expect(statusLine(task({ dueAt: daysFromNow(-1) }), today).late).toBe(true);
    expect(statusLine(task({ dueAt: daysFromNow(2) }), today).late).toBe(false);
    expect(dueTimeNote(task({ dueAt: daysFromNow(-2) })).text).toBe(
      "2 days late",
    );
    expect(dueTimeNote(task({ dueAt: daysFromNow(2) })).text).toMatch(/^by /);
    expect(dueTimeNote(task({ closesAt: daysFromNow(2) })).text).toMatch(
      /^closes /,
    );
  });

  it("is asked about after a year, unless it has a date", () => {
    expect(isStale(task({ since: "2026-01-01" }), today)).toBe(true);
    expect(isStale(task({ since: "2026-01-02" }), today)).toBe(false);
    expect(
      isStale(task({ since: "2025-01-01", dueAt: daysFromNow(9) }), today),
    ).toBe(false);
  });
});

describe("the period", () => {
  it("has its days, also over New Year", () => {
    expect(periodDay(plan())).toEqual({ day: 6, days: 14 });
    const days = daysOf({ start: "2026-12-27", end: "2027-01-09" });
    expect(days).toHaveLength(14);
    expect([days[0], days[5], days[13]]).toEqual([
      "2026-12-27",
      "2027-01-01",
      "2027-01-09",
    ]);
  });

  it("names its days without the year", () => {
    expect(spanText({ start: "2026-12-27", end: "2027-01-09" })).not.toMatch(
      /202[67]/,
    );
    expect(spanText({ start: "2027-01-03", end: "2027-01-09" })).not.toMatch(
      /2027/,
    );
  });
});

describe("the plan as a whole", () => {
  const done = task({ id: "idea-2", state: "done", position: 2 });

  it("counts what is left", () => {
    expect(toGoText(plan({ big3: [task(), done], doneToday: 1 }))).toBe(
      "1 to go, 1 done today",
    );
    expect(toGoText(plan({ big3: [done], doneToday: 4 }))).toBe(
      "All done, 4 done today",
    );
    expect(toGoText(plan({ big3: [task()] }))).toBe("1 to go");
  });

  it("opens with the focus, with today, or with the projects", () => {
    expect(startView(plan({ big3: [task()] }))).toBe("focus");
    expect(startView(plan({ big3: [done] }))).toBe("today");
    expect(startView(plan({ thisWeek: [task()] }))).toBe("today");
    const project = { id: "p", key: "FR", title: "Frogs" };
    expect(
      startView(
        plan({
          settings: { periodDays: 14, periodEnd: "2027-01-09", project },
        }),
      ),
    ).toBe("today");
    // Somebody who does not plan here finds the board as before.
    expect(startView(plan({ needsYou: [task()] }))).toBe("projects");
  });

  it("reads a priority in front of a new title", () => {
    expect(parseEntry("[A] Write the talk ")).toEqual({
      title: "Write the talk",
      priority: "A",
    });
    expect(parseEntry("[c] Later")).toEqual({ title: "Later", priority: "C" });
    expect(parseEntry(" [D] is no priority")).toEqual({
      title: "[D] is no priority",
    });
    expect(parseEntry("[A]")).toEqual({ title: "[A]" });
  });
});
