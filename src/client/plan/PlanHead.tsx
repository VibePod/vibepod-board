import type { ReactNode } from "react";
import type { PersonalPlan } from "../../shared/types.js";
import vibepodIconUrl from "../assets/icon.png";
import { periodDay, shortDay } from "./planText.js";

/** The days of the period as a row of segments: gone, today, to come. */
export const PeriodBar = ({ plan }: { plan: PersonalPlan }) => {
  const { day, days } = periodDay(plan);
  return (
    <div className="period-bar">
      <div aria-hidden="true">
        {Array.from({ length: days }, (_, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: a segment is its day
            key={index}
            className={
              index + 1 < day ? "is-gone" : index + 1 === day ? "is-today" : ""
            }
          />
        ))}
      </div>
      <p>
        Day {day} of {days}, ends {shortDay(plan.period.end, plan.today)}
      </p>
    </div>
  );
};

/** The dark top of a page of the plan. On a phone it is all the header there is, so the
 * logo in it leads to the projects. */
export const PlanHead = ({
  title,
  isPhone,
  onProjects,
  actions,
  children,
}: {
  title: string;
  isPhone: boolean;
  onProjects: () => void;
  actions?: ReactNode;
  children?: ReactNode;
}) => (
  <header className="plan-head">
    <div className="plan-head-inner">
      <div className="plan-head-row">
        <h1>{title}</h1>
        <div className="plan-head-actions">
          {actions}
          {isPhone && (
            <button
              type="button"
              className="plan-projects"
              aria-label="Projects"
              onClick={onProjects}
            >
              <img src={vibepodIconUrl} alt="" />
            </button>
          )}
        </div>
      </div>
      {children}
    </div>
  </header>
);
