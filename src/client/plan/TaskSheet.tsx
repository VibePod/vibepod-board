import { Modal } from "@mantine/core";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { PersonalPlan, PlanTask, Project } from "../../shared/types.js";
import { big5Limit, slotNames, taskLabel } from "./planText.js";
import { canPause, taskFacts } from "./TaskPage.js";
import type { GivenSlot } from "./usePlan.js";

type Place = Exclude<GivenSlot, "none">;

const places: Place[] = ["big3", "big5", "this_week", "next_week", "later"];

/** The open tasks that fill a place which only holds so many. Empty while it has room. */
const fillers = (plan: PersonalPlan, place: Place): PlanTask[] => {
  if (place === "big3" && plan.freeBig3.length === 0) {
    return plan.big3.filter((task) => task.state !== "done");
  }
  if (place === "big5" && plan.big5.length >= big5Limit) return plan.big5;
  return [];
};

/** What can be done with a task from a list, without leaving the list. */
export const TaskSheet = ({
  task,
  plan,
  projects,
  isPhone,
  isBusy,
  showOpen = true,
  onClose,
  onOpen,
  onMove,
  onSwap,
  onState,
}: {
  task: PlanTask | null;
  plan: PersonalPlan;
  projects: Project[];
  isPhone: boolean;
  isBusy: boolean;
  /** Off on the task's own page. */
  showOpen?: boolean;
  onClose: () => void;
  onOpen: (task: PlanTask) => void;
  onMove: (task: PlanTask, place: Place) => void;
  onSwap: (task: PlanTask, place: "big3" | "big5", leaving: PlanTask) => void;
  onState: (task: PlanTask, state: PlanTask["state"]) => void;
}) => {
  const [full, setFull] = useState<"big3" | "big5" | null>(null);
  const id = task?.id;
  // biome-ignore lint/correctness/useExhaustiveDependencies: another task starts over
  useEffect(() => setFull(null), [id]);

  const choose = (place: Place) => {
    if (!task) return;
    if (task.slot === place) {
      onClose();
      return;
    }
    if (
      (place === "big3" || place === "big5") &&
      fillers(plan, place).length > 0
    ) {
      setFull(place);
      return;
    }
    onMove(task, place);
  };

  return (
    <Modal
      opened={task !== null}
      onClose={onClose}
      centered={!isPhone}
      radius={isPhone ? 0 : 18}
      size="md"
      title={
        task && (
          <span className="sheet-title">
            <span>{taskLabel(task)}</span>
            <strong>{task.title}</strong>
          </span>
        )
      }
      classNames={{
        inner: isPhone ? "plan-sheet-inner" : undefined,
        content: isPhone ? "plan-sheet-content" : undefined,
        body: "plan-sheet",
      }}
      closeButtonProps={{ "aria-label": "Close" }}
    >
      {task && full && (
        <div className="sheet-swap">
          <p>{slotNames[full]} is full. Which one goes back to This week?</p>
          {fillers(plan, full).map((filler) => (
            <button
              key={filler.id}
              type="button"
              disabled={isBusy}
              onClick={() => onSwap(task, full, filler)}
            >
              <strong>{taskLabel(filler)}</strong> {filler.title}
            </button>
          ))}
        </div>
      )}
      {task && !full && (
        <>
          <dl>
            {taskFacts(
              task,
              plan.today,
              projects.find((project) => project.id === task.projectId),
            ).map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {task.question && <p className="sheet-question">{task.question}</p>}
          {showOpen && (
            <button
              type="button"
              className="sheet-open"
              onClick={() => onOpen(task)}
            >
              Open task
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          )}
          {task.state !== "done" && (
            <>
              {/* biome-ignore lint/a11y/useSemanticElements: these are buttons and no form fields */}
              <div className="sheet-places" role="group" aria-label="When">
                {places.map((place) => (
                  <button
                    key={place}
                    type="button"
                    aria-pressed={task.slot === place}
                    disabled={isBusy}
                    onClick={() => choose(place)}
                  >
                    {slotNames[place]}
                  </button>
                ))}
              </div>
              <div className="task-actions">
                {canPause(task) && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      onState(task, task.state === "doing" ? "todo" : "doing")
                    }
                  >
                    {task.state === "doing" ? "Pause" : "Start"}
                  </button>
                )}
                <button
                  type="button"
                  className="is-primary"
                  disabled={isBusy}
                  onClick={() => onState(task, "done")}
                >
                  Done
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
};
