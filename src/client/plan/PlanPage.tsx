import { Settings } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { PersonalPlan, PlanTask } from "../../shared/types.js";
import { PeriodBar, PlanHead } from "./PlanHead.js";
import {
  big3Numbers,
  big5Limit,
  isQuick,
  isStale,
  shortDay,
  sinceDay,
  spanText,
} from "./planText.js";
import { QuickSection } from "./QuickSection.js";
import { type ListActions, PlanSection, TaskRow } from "./TaskRow.js";

/** Later can hold a whole backlog; the rest is one tap away. */
const laterShown = 12;
/** Old tasks are asked about a few at a time. */
const staleShown = 4;

/** The plan as a whole: what is now, next, this week, next week and later. */
export const PlanPage = ({
  plan,
  isPhone,
  setup,
  isBusy,
  onFinish,
  onSelect,
  onKeep,
  onKeepInLater,
  onDrop,
  onProjects,
  onSettings,
}: ListActions & {
  plan: PersonalPlan;
  isPhone: boolean;
  setup: ReactNode;
  isBusy: boolean;
  /** Puts a left over task into this week. */
  onKeep: (task: PlanTask) => void;
  onKeepInLater: (task: PlanTask) => void;
  onDrop: (task: PlanTask) => void;
  onProjects: () => void;
  onSettings: () => void;
}) => {
  const [showsAll, setShowsAll] = useState(false);
  const row = (task: PlanTask) => (
    <TaskRow
      key={task.id}
      task={task}
      today={plan.today}
      onFinish={onFinish}
      onOpen={onSelect}
    />
  );
  const freeText = (free: number) =>
    free > 0 ? `${free} ${free === 1 ? "slot" : "slots"} free` : undefined;
  // The quick ones are listed below, and the old ones are asked about.
  const waiting = plan.later.filter((task) => !isQuick(task));
  const stale = waiting.filter((task) => isStale(task, plan.today));
  const later = waiting.filter((task) => !stale.includes(task));
  const shown = showsAll ? later : later.slice(0, laterShown);
  const big3 = plan.big3.filter((task) => task.state !== "done");
  const inThree = big3Numbers.length - plan.freeBig3.length;
  return (
    <>
      <PlanHead
        title={isPhone ? "Plan" : spanText(plan.period)}
        isPhone={isPhone}
        onProjects={onProjects}
        actions={
          <button
            type="button"
            className="plan-settings-button"
            aria-label="Plan settings"
            onClick={onSettings}
          >
            <Settings size={20} aria-hidden="true" />
          </button>
        }
      >
        <PeriodBar plan={plan} />
      </PlanHead>
      <div className="plan-content plan-board">
        {setup}
        {!isPhone && (
          <PlanSection
            title="BIG 3"
            info={`${inThree} of 3`}
            tone="accent"
            empty={freeText(plan.freeBig3.length)}
          >
            {big3.map(row)}
          </PlanSection>
        )}
        <PlanSection
          title="BIG 5"
          info={`${plan.big5.length} of ${big5Limit}`}
          empty={freeText(big5Limit - plan.big5.length)}
        >
          {plan.big5.map(row)}
        </PlanSection>
        <PlanSection
          title="This week"
          info={`until ${shortDay(plan.week.end, plan.today)}`}
          empty={
            plan.thisWeek.length + plan.leftOver.length === 0
              ? "Nothing planned."
              : undefined
          }
        >
          {plan.leftOver.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              today={plan.today}
              note={{
                text: `left over, since ${sinceDay(task.since, plan.today)}`,
                late: false,
              }}
              onFinish={onFinish}
              onOpen={onSelect}
            >
              <span className="plan-row-actions">
                <button
                  type="button"
                  aria-label={`Keep ${task.key} in this week`}
                  disabled={isBusy}
                  onClick={() => onKeep(task)}
                >
                  Keep
                </button>
              </span>
            </TaskRow>
          ))}
          {plan.thisWeek.map(row)}
        </PlanSection>
        <PlanSection
          title="Next week"
          info={spanText(plan.followingWeek)}
          empty={plan.nextWeek.length === 0 ? "Nothing planned." : undefined}
        >
          {plan.nextWeek.map(row)}
        </PlanSection>
        <div className="plan-later">
          <PlanSection
            title="Later"
            info="comes up by date"
            empty={
              later.length > laterShown ? (
                <button
                  type="button"
                  className="plan-more"
                  onClick={() => setShowsAll((current) => !current)}
                >
                  {showsAll
                    ? "Show fewer"
                    : `${later.length - laterShown} more`}
                </button>
              ) : later.length === 0 ? (
                "Nothing is waiting."
              ) : undefined
            }
          >
            {shown.map(row)}
          </PlanSection>
          <QuickSection
            plan={plan}
            shown={4}
            onFinish={onFinish}
            onSelect={onSelect}
          />
          <PlanSection
            title="Still want these?"
            info={
              stale.length > staleShown
                ? `${stale.length} untouched for a year`
                : "untouched for a year"
            }
          >
            {stale.slice(0, staleShown).map((task) => (
              <TaskRow
                key={task.id}
                task={task}
                today={plan.today}
                onOpen={onSelect}
              >
                <span className="plan-row-actions">
                  <button
                    type="button"
                    aria-label={`Keep ${task.key}`}
                    disabled={isBusy}
                    onClick={() => onKeepInLater(task)}
                  >
                    Keep
                  </button>
                  <button
                    type="button"
                    aria-label={`Drop ${task.key}`}
                    disabled={isBusy}
                    onClick={() => onDrop(task)}
                  >
                    Drop
                  </button>
                </span>
              </TaskRow>
            ))}
          </PlanSection>
        </div>
      </div>
    </>
  );
};
