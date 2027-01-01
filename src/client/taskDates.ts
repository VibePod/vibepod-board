import type { Idea, TaskPriority } from "../shared/types.js";

const pad = (value: number) => String(value).padStart(2, "0");

/** A stored moment as a `datetime-local` field takes it, in the reader's time zone. */
export const toDateTimeInput = (value: string | undefined) => {
  if (!value) return "";
  const at = new Date(value);
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `${day}T${pad(at.getHours())}:${pad(at.getMinutes())}`;
};

/** What a `datetime-local` field holds as the API takes it; empty clears the date. */
export const fromDateTimeInput = (value: string) =>
  value ? new Date(value).toISOString() : "";

/** Midnight of the day, so that two of them are whole days apart. */
const dayOf = (at: Date) =>
  new Date(at.getFullYear(), at.getMonth(), at.getDate());

/** Whole days from `from` to `to` in the reader's time zone; negative when `to` is earlier. */
export const daysBetween = (from: Date, to: Date) =>
  // Rounded, because a day with a clock change has 23 or 25 hours.
  Math.round((dayOf(to).getTime() - dayOf(from).getTime()) / 86_400_000);

const time = (at: Date) =>
  new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(at);

/** Whether a date needs its year to be understood. Around New Year it does not. */
export const isYearAway = (at: Date, now: Date) =>
  Math.abs(daysBetween(now, at)) > 300;

export const shortDate = (at: Date, now = new Date()) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(isYearAway(at, now) ? { year: "numeric" } : {}),
  }).format(at);

/** How a due date reads next to a task: how late it is, else when it comes. */
export const dueText = (dueAt: string, now = new Date()) => {
  const at = new Date(dueAt);
  const days = daysBetween(now, at);
  if (at < now) {
    if (days === 0) return { text: `due ${time(at)}`, late: true };
    return {
      text: days === -1 ? "1 day late" : `${-days} days late`,
      late: true,
    };
  }
  if (days === 0) return { text: `today ${time(at)}`, late: false };
  if (days === 1) return { text: `tomorrow ${time(at)}`, late: false };
  return { text: shortDate(at, now), late: false };
};

const priorityRank: Record<TaskPriority, number> = { A: 0, B: 1, C: 2 };

/** A before B before C before none. */
export const comparePriority = (a: Idea, b: Idea) =>
  (a.priority ? priorityRank[a.priority] : 3) -
  (b.priority ? priorityRank[b.priority] : 3);

/** What is due first comes first; tasks without a date come last. */
export const compareDue = (a: Idea, b: Idea) =>
  (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999");
