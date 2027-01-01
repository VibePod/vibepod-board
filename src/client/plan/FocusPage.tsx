import { ChevronRight } from "lucide-react";
import type { PersonalPlan, PlanTask } from "../../shared/types.js";
import { Pad } from "./Pad.js";
import {
  big3Numbers,
  longDay,
  statusLine,
  taskLabel,
  toGoText,
} from "./planText.js";

/** How many steps a card has room for. */
const shownSteps = 6;

const Progress = ({ task }: { task: PlanTask }) => {
  const steps = task.steps ?? [];
  return (
    <span className="focus-progress" aria-hidden="true">
      {steps.map((step, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: a segment is its place in the row
          key={index}
          className={step.done ? "is-done" : ""}
        />
      ))}
    </span>
  );
};

const Steps = ({ task, isPhone }: { task: PlanTask; isPhone: boolean }) => {
  const steps = task.steps ?? [];
  if (steps.length === 0) return null;
  const done = steps.filter((step) => step.done).length;
  const next = steps.findIndex((step) => !step.done);
  const nextText = next < 0 ? "All steps are done" : (steps[next]?.text ?? "");
  if (isPhone) {
    return (
      <>
        <span className="focus-next">
          {next >= 0 && <strong>Next </strong>}
          {nextText}
        </span>
        <Progress task={task} />
      </>
    );
  }
  // A long list starts at the step before the next one, where the work is.
  const first = Math.max(
    0,
    Math.min(next < 0 ? 0 : next - 1, steps.length - shownSteps),
  );
  const shown = steps.slice(first, first + shownSteps);
  const hidden = steps.length - shown.length;
  return (
    <>
      <span className="focus-steps">
        {shown.map((step, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: two steps can read the same
            key={index}
            className={
              step.done ? "is-done" : first + index === next ? "is-next" : ""
            }
          >
            <Pad look={step.done ? "done" : "open"} size={25} />
            <span>{step.text}</span>
          </span>
        ))}
      </span>
      <span className="focus-info">
        {done} of {steps.length} done
        {hidden > 0 && `, ${hidden} more`}
      </span>
      <Progress task={task} />
    </>
  );
};

/** The three tasks that count now, and nothing else. */
export const FocusPage = ({
  plan,
  isPhone,
  onOpen,
  onPick,
}: {
  plan: PersonalPlan;
  isPhone: boolean;
  onOpen: (task: PlanTask) => void;
  /** Leads to BIG 5, to fill a free place. */
  onPick: () => void;
}) => {
  const open = plan.big3.filter((task) => task.state !== "done");
  const isDoing = open.some((task) => task.state === "doing");
  return (
    <div className="focus-page">
      <header className="focus-head">
        <h1>{isPhone ? "Focus" : longDay(plan.today)}</h1>
        <span>{toGoText(plan)}</span>
      </header>
      <div className="focus-cards">
        {big3Numbers.map((number) => {
          const task = open.find((item) => item.position === number);
          if (!task) {
            return plan.hiddenBig3.includes(number) ? null : (
              <button
                key={number}
                type="button"
                className="focus-free"
                onClick={onPick}
              >
                Free slot: pick one from BIG 5
              </button>
            );
          }
          // What is in progress stands out; while nothing is, the first one does.
          const isHot = isDoing ? task.state === "doing" : task === open[0];
          const status = statusLine(task, plan.today);
          return (
            <button
              key={number}
              type="button"
              className={`focus-card${isHot ? " is-hot" : ""}`}
              onClick={() => onOpen(task)}
            >
              <span className="focus-card-head">
                <Pad look="number" number={number} size={isPhone ? 44 : 84} />
                <span className="focus-card-state">
                  <strong>{taskLabel(task)}</strong>
                  <span className={status.late ? "is-late" : ""}>
                    {status.text}
                  </span>
                </span>
                {isPhone && <ChevronRight size={20} aria-hidden="true" />}
              </span>
              <span className="focus-title">{task.title}</span>
              <Steps task={task} isPhone={isPhone} />
            </button>
          );
        })}
      </div>
    </div>
  );
};
