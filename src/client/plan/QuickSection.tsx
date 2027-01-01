import { useState } from "react";
import type { PersonalPlan } from "../../shared/types.js";
import { type ListActions, PlanSection, TaskRow } from "./TaskRow.js";

/** The tasks with the label `quick`, a few at a time. */
export const QuickSection = ({
  plan,
  shown,
  onFinish,
  onSelect,
}: ListActions & { plan: PersonalPlan; shown: number }) => {
  const [showsAll, setShowsAll] = useState(false);
  const { quick, today } = plan;
  const more = quick.length - shown;
  return (
    <PlanSection
      title="Low hanging fruits"
      info={more > 0 ? `${quick.length} in all` : undefined}
      empty={
        more > 0 && (
          <button
            type="button"
            className="plan-more"
            onClick={() => setShowsAll((current) => !current)}
          >
            {showsAll ? "Show fewer" : `${more} more`}
          </button>
        )
      }
    >
      {(showsAll ? quick : quick.slice(0, shown)).map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          today={today}
          note={{ text: "", late: false }}
          onFinish={onFinish}
          onOpen={onSelect}
        />
      ))}
    </PlanSection>
  );
};
