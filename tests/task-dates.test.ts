import { describe, expect, it } from "vitest";
import {
  daysBetween,
  dueText,
  fromDateTimeInput,
  toDateTimeInput,
} from "../src/client/taskDates.js";
import { filterAndSortTasks } from "../src/client/taskListUtils.js";
import type { Idea } from "../src/shared/types.js";

const at = (day: number, hour = 9) => new Date(2027, 0, day, hour);

describe("due dates", () => {
  const now = at(6, 12);

  it.each([
    [at(6, 17), "today", false],
    [at(7), "tomorrow", false],
    [at(6, 9), "due", true],
    [at(5), "1 day late", true],
    [at(2), "4 days late", true],
  ])("reads %s as %s", (due, text, late) => {
    const shown = dueText(due.toISOString(), now);
    expect(shown.text).toContain(text);
    expect(shown.late).toBe(late);
  });

  it("names the day of a later date, and the year once it is another", () => {
    expect(dueText(at(11).toISOString(), now).text).toContain("11");
    expect(
      dueText(new Date(2028, 0, 3).toISOString(), now).text.includes("2028"),
    ).toBe(true);
  });

  it("counts calendar days, not 24 hours", () => {
    expect(daysBetween(at(6, 23), at(7, 1))).toBe(1);
    expect(daysBetween(at(7, 1), at(6, 23))).toBe(-1);
    // A month with both clock changes of a year between its ends.
    expect(daysBetween(new Date(2027, 2, 1), new Date(2027, 10, 30))).toBe(274);
  });

  it("keeps the moment when a form field shows and returns it", () => {
    const stored = at(6, 17).toISOString();
    expect(fromDateTimeInput(toDateTimeInput(stored))).toBe(stored);
    expect(toDateTimeInput(undefined)).toBe("");
    expect(fromDateTimeInput("")).toBe("");
  });
});

describe("sorting the task list", () => {
  const task = (title: string, patch: Partial<Idea> = {}): Idea => ({
    id: title,
    projectId: "project-1",
    taskNumber: 1,
    title,
    summary: "",
    details: "",
    status: "ready",
    labels: [],
    acceptanceCriteria: [],
    dependsOn: [],
    blocks: [],
    blockedBy: [],
    createdAt: "2027-01-01T00:00:00.000Z",
    updatedAt: "2027-01-01T00:00:00.000Z",
    ...patch,
  });
  const tasks = [
    task("none"),
    task("late C", { priority: "C", dueAt: at(1).toISOString() }),
    task("A without a date", { priority: "A" }),
    task("A next week", { priority: "A", dueAt: at(11).toISOString() }),
  ];
  const titles = (sort: "due_asc" | "priority_asc") =>
    filterAndSortTasks(tasks, { sort }).map((item) => item.title);

  it("puts what is due first at the top", () => {
    expect(titles("due_asc")).toEqual([
      "late C",
      "A next week",
      "A without a date",
      "none",
    ]);
  });

  it("puts A first, and the sooner of two A tasks before the other", () => {
    expect(titles("priority_asc")).toEqual([
      "A next week",
      "A without a date",
      "late C",
      "none",
    ]);
  });
});
