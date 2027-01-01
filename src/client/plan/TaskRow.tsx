import type { ReactNode } from "react";
import type { PlanTask } from "../../shared/types.js";
import { Pad } from "./Pad.js";
import { type Note, statusLine, taskLabel } from "./planText.js";

export type ListActions = {
  onFinish: (task: PlanTask) => void;
  onSelect: (task: PlanTask) => void;
};

/** One task in a list: tick it off on the left, open it with the rest of the row. */
export const TaskRow = ({
  task,
  today,
  onFinish,
  onOpen,
  lead,
  note,
  children,
}: {
  task: PlanTask;
  today: string;
  /** Left out where a task cannot be finished from the list. */
  onFinish?: (task: PlanTask) => void;
  onOpen: (task: PlanTask) => void;
  /** Takes the place of the check mark, such as a date. */
  lead?: ReactNode;
  /** Says something else than how long the task has been waiting. */
  note?: Note;
  /** Buttons at the end of the row. */
  children?: ReactNode;
}) => {
  const status = note ?? statusLine(task, today);
  return (
    <li className="plan-row">
      {onFinish && (
        <button
          type="button"
          className="plan-row-check"
          aria-label={`Mark ${task.key} as done`}
          onClick={() => onFinish(task)}
        >
          <Pad look={task.state === "doing" ? "doing" : "open"} size={24} />
        </button>
      )}
      {lead !== undefined && <span className="plan-row-lead">{lead}</span>}
      <button
        type="button"
        className="plan-row-main"
        onClick={() => onOpen(task)}
      >
        <span className="plan-row-title">{task.title}</span>
        <span className="plan-row-meta">
          <strong>{taskLabel(task)}</strong>
          <span className={status.late ? "is-late" : ""}>{status.text}</span>
        </span>
      </button>
      {children}
    </li>
  );
};

/** A titled list of tasks. Shows nothing when it is empty, unless `empty` says something. */
export const PlanSection = ({
  title,
  info,
  tone,
  empty,
  children,
}: {
  title: string;
  info?: string;
  tone?: "accent";
  empty?: ReactNode;
  children: ReactNode[];
}) => {
  const rows = children.filter(Boolean);
  if (rows.length === 0 && !empty) return null;
  return (
    <section className={`plan-section${tone ? ` is-${tone}` : ""}`}>
      <div className="plan-section-head">
        <h2>{title}</h2>
        {info && <span>{info}</span>}
      </div>
      <div className="plan-list">
        {rows.length > 0 && <ul>{rows}</ul>}
        {empty && <p className="plan-empty">{empty}</p>}
      </div>
    </section>
  );
};
