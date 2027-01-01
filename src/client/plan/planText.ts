import type {
  PersonalPlan,
  PlanSlot,
  PlanSpan,
  PlanTask,
  TaskPriority,
} from "../../shared/types.js";
import type { PlanView } from "../navigation.js";
import { daysBetween, dueText, isYearAway, shortDate } from "../taskDates.js";

export const big3Numbers = [1, 2, 3] as const;
export const big5Limit = 5;

export const slotNames: Record<PlanSlot, string> = {
  big3: "BIG 3",
  big5: "BIG 5",
  this_week: "This week",
  next_week: "Next week",
  later: "Later",
  left_over: "Left over",
};

/** A day of the plan. It is a day on the calendar and no moment, so it has no time zone. */
export const parseDay = (day: string) => {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
};

export const longDay = (day: string) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(parseDay(day));

export const shortDay = (day: string, today?: string) =>
  shortDate(parseDay(day), today ? parseDay(today) : undefined);

/** A day something has lasted from, without its weekday: `5 Dec`. */
export const sinceDay = (day: string, today: string) =>
  new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "short",
    ...(isYearAway(parseDay(day), parseDay(today)) ? { year: "numeric" } : {}),
  }).format(parseDay(day));

/** `27 December – 9 January`, as the reader's language writes it. */
export const spanText = ({ start, end }: PlanSpan) => {
  const format = new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    month: "long",
  });
  const [first, last] = [parseDay(start), parseDay(end)];
  // A range over New Year would spell out both years.
  return first.getFullYear() === last.getFullYear()
    ? format.formatRange(first, last)
    : `${format.format(first)} – ${format.format(last)}`;
};

/** The days of a span, each as `2027-01-01`. */
export const daysOf = ({ start, end }: PlanSpan) => {
  const first = parseDay(start);
  const pad = (value: number) => String(value).padStart(2, "0");
  return Array.from(
    { length: daysBetween(first, parseDay(end)) + 1 },
    (_, index) => {
      const day = new Date(
        first.getFullYear(),
        first.getMonth(),
        first.getDate() + index,
      );
      return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    },
  );
};

/** Where today is in its period: the sixth of 14 days. */
export const periodDay = (plan: PersonalPlan) => ({
  day: daysBetween(parseDay(plan.period.start), parseDay(plan.today)) + 1,
  days: daysBetween(parseDay(plan.period.start), parseDay(plan.period.end)) + 1,
});

/** `FR-11 · A` */
export const taskLabel = (task: PlanTask) =>
  task.priority ? `${task.key} · ${task.priority}` : task.key;

/** What is going on with the task, in the words of its board. */
export const stateText = (task: PlanTask) => {
  if (task.state === "done") return "Done";
  if (task.column === "review") return "In review";
  if (task.column === "pr_ready") return "PR ready";
  if (task.state === "doing") return "Doing";
  return "";
};

export type Note = { text: string; late: boolean };

/** The one thing worth knowing about a task next to its title: how late it is or when it is
 * due, else how long it has been waiting. */
export const taskNote = (
  task: PlanTask,
  today: string,
  now = new Date(),
): Note => {
  if (task.dueAt) return dueText(task.dueAt, now);
  if (task.closesAt) {
    const closes = dueText(task.closesAt, now);
    return {
      text: closes.late ? "closed" : `closes ${closes.text}`,
      late: closes.late,
    };
  }
  const days = daysBetween(parseDay(task.since), parseDay(today));
  if (task.slot === "big3") {
    if (days > 1) return { text: `${days} days in BIG 3`, late: false };
    return {
      text: days === 1 ? "since yesterday" : "since today",
      late: false,
    };
  }
  return {
    text: days > 0 ? `since ${sinceDay(task.since, today)}` : "since today",
    late: false,
  };
};

/** State and note in one line: `Doing, 4 days late`. */
export const statusLine = (task: PlanTask, today: string): Note => {
  const state = stateText(task);
  const note = taskNote(task, today);
  if (!state) return note;
  // What is under way says so; how long it was waiting before that no longer matters.
  return note.late || task.dueAt
    ? { text: `${state}, ${note.text}`, late: note.late }
    : { text: state, late: false };
};

/** In a list that is sorted by date, the margin has the day and the note only the time. */
export const dueDay = (task: PlanTask) => {
  const at = task.dueAt ?? task.closesAt;
  return at
    ? new Intl.DateTimeFormat(undefined, {
        weekday: "short",
        day: "numeric",
      }).format(new Date(at))
    : "";
};

export const dueTimeNote = (task: PlanTask, now = new Date()): Note => {
  const at = task.dueAt ?? task.closesAt;
  if (!at) return { text: "", late: false };
  const state = stateText(task);
  const due = dueText(at, now);
  const time = new Intl.DateTimeFormat(undefined, {
    timeStyle: "short",
  }).format(new Date(at));
  const note = due.late ? due.text : `${task.dueAt ? "by" : "closes"} ${time}`;
  return { text: state ? `${state}, ${note}` : note, late: due.late };
};

/** Small enough to be done in between; these have a list of their own. */
export const isQuick = (task: PlanTask) =>
  task.labels.some((label) => label.toLowerCase() === "quick");

/** `3 to go, 1 done today` */
export const toGoText = (plan: PersonalPlan) => {
  const open = plan.big3.filter((task) => task.state !== "done").length;
  const done = plan.doneToday > 0 ? `, ${plan.doneToday} done today` : "";
  return `${open > 0 ? `${open} to go` : "All done"}${done}`;
};

/** A task nobody has touched for a year: wanted still, or only kept? */
export const isStale = (task: PlanTask, today: string) =>
  !task.dueAt &&
  !task.closesAt &&
  task.state === "todo" &&
  daysBetween(parseDay(task.since), parseDay(today)) >= 365;

/** What was typed into the entry line. `[A] Write the talk` gives it the priority A. */
export const parseEntry = (
  text: string,
): { title: string; priority?: TaskPriority } => {
  const marked = text.match(/^\s*\[([abc])\]\s*(.*\S)\s*$/i);
  return marked
    ? {
        title: marked[2] ?? "",
        priority: marked[1]?.toUpperCase() as TaskPriority,
      }
    : { title: text.trim() };
};

/** What the board opens with: the tasks in focus, the plan, or the projects for somebody who
 * does not plan here. */
export const startView = (plan: PersonalPlan): PlanView | "projects" => {
  if (plan.big3.some((task) => task.state !== "done")) return "focus";
  const planned =
    plan.settings.project ||
    [plan.big3, plan.big5, plan.thisWeek, plan.nextWeek, plan.leftOver].some(
      (tasks) => tasks.length > 0,
    );
  return planned ? "today" : "projects";
};
