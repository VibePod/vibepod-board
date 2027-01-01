import type { ReactNode } from "react";
import type { PersonalPlan, PlanTask } from "../../shared/types.js";
import { PeriodBar, PlanHead } from "./PlanHead.js";
import {
  big3Numbers,
  dueDay,
  dueTimeNote,
  longDay,
  sinceDay,
} from "./planText.js";
import { QuickSection } from "./QuickSection.js";
import { type ListActions, PlanSection, TaskRow } from "./TaskRow.js";

const needNote = (task: PlanTask, today: string) => ({
  text:
    task.need === "answer"
      ? `asks: ${task.question}`
      : `approved ${sinceDay(task.since, today)}, no pull request yet`,
  late: false,
});

/** Today: the BIG 3, and everything that asks for attention around them. */
export const TodayPage = ({
  plan,
  isPhone,
  setup,
  onFinish,
  onSelect,
  onOpen,
  onPick,
  onProjects,
}: ListActions & {
  plan: PersonalPlan;
  isPhone: boolean;
  /** What is left to set up, if anything. */
  setup: ReactNode;
  onOpen: (task: PlanTask) => void;
  onPick: () => void;
  onProjects: () => void;
}) => {
  const open = plan.big3.filter((task) => task.state !== "done");
  return (
    <>
      <PlanHead
        title={longDay(plan.today)}
        isPhone={isPhone}
        onProjects={onProjects}
      >
        <PeriodBar plan={plan} />
        <section className="today-big3" aria-label="BIG 3">
          <h2>BIG 3</h2>
          <ul>
            {open.map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                today={plan.today}
                onFinish={onFinish}
                onOpen={onOpen}
              />
            ))}
            {big3Numbers
              .filter((number) => plan.freeBig3.includes(number))
              .map((number) => (
                <li key={number}>
                  <button type="button" className="today-free" onClick={onPick}>
                    Free slot: pick one from BIG 5
                  </button>
                </li>
              ))}
          </ul>
        </section>
      </PlanHead>
      <div className="plan-content plan-columns">
        {setup}
        <PlanSection title="Needs you" info="from your agents">
          {plan.needsYou.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              today={plan.today}
              note={needNote(task, plan.today)}
              onOpen={onSelect}
            />
          ))}
        </PlanSection>
        <PlanSection title="Doing">
          {plan.doing.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              today={plan.today}
              onFinish={onFinish}
              onOpen={onSelect}
            />
          ))}
        </PlanSection>
        <PlanSection
          title="Coming up"
          info="next 7 days"
          empty={
            plan.comingUp.length === 0
              ? "Nothing is due in the next 7 days."
              : undefined
          }
        >
          {plan.comingUp.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              today={plan.today}
              lead={dueDay(task)}
              note={dueTimeNote(task)}
              onOpen={onSelect}
            />
          ))}
        </PlanSection>
        <PlanSection title="Left over" info="from weeks that are over">
          {plan.leftOver.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              today={plan.today}
              onFinish={onFinish}
              onOpen={onSelect}
            />
          ))}
        </PlanSection>
        <QuickSection
          plan={plan}
          shown={3}
          onFinish={onFinish}
          onSelect={onSelect}
        />
      </div>
    </>
  );
};
