import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import type { PersonalPlan, PlanPeriod, PlanTask } from "../../shared/types.js";
import { api } from "../api.js";
import { Pad } from "./Pad.js";
import { PlanHead } from "./PlanHead.js";
import { daysOf, parseDay, shortDay, spanText, taskLabel } from "./planText.js";

/** What got done, one period at a time. */
export const DonePage = ({
  plan,
  isPhone,
  onOpen,
  onProjects,
}: {
  plan: PersonalPlan;
  isPhone: boolean;
  onOpen: (task: PlanTask) => void;
  onProjects: () => void;
}) => {
  const [offset, setOffset] = useState(0);
  const [period, setPeriod] = useState<PlanPeriod | null>(null);
  const [error, setError] = useState("");

  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed plan can hold more done work
  useEffect(() => {
    let cancelled = false;
    api<PlanPeriod>(`/api/plan/period?offset=${offset}`)
      .then((fresh) => {
        if (cancelled) return;
        setPeriod(fresh);
        setError("");
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [offset, plan]);

  const byDay = new Map(period?.days.map((day) => [day.date, day.items]));
  const days = period ? daysOf(period.period) : [];
  const most = Math.max(1, ...[...byDay.values()].map((items) => items.length));
  const total = period
    ? `${period.done} done${period.offset === 0 ? " so far" : ""}`
    : "";
  return (
    <>
      <PlanHead title="Done" isPhone={isPhone} onProjects={onProjects}>
        <div className="done-period">
          <button
            type="button"
            aria-label="Earlier period"
            disabled={!period?.hasEarlier}
            onClick={() => setOffset((current) => current - 1)}
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <div>
            <strong>{period ? spanText(period.period) : " "}</strong>
            <span>{total}</span>
          </div>
          <button
            type="button"
            aria-label="Later period"
            disabled={offset === 0}
            onClick={() => setOffset((current) => current + 1)}
          >
            <ChevronRight size={22} aria-hidden="true" />
          </button>
        </div>
        <div className="done-bars" role="img" aria-label={`${total}, by day`}>
          {days.map((day) => {
            const count = byDay.get(day)?.length ?? 0;
            return (
              <span key={day} className={day === plan.today ? "is-today" : ""}>
                <b>{count || ""}</b>
                <i
                  className={count ? "is-filled" : ""}
                  style={{
                    height: count
                      ? `${8 + Math.round((30 * count) / most)}px`
                      : 2,
                  }}
                />
                {new Intl.DateTimeFormat(undefined, {
                  weekday: "narrow",
                }).format(parseDay(day))}
              </span>
            );
          })}
        </div>
      </PlanHead>
      <div className="plan-content plan-columns">
        {error && (
          <p className="plan-alert" role="alert">
            {error}
          </p>
        )}
        {period?.days.length === 0 && (
          <p className="plan-nothing">Nothing was finished in this period.</p>
        )}
        {period?.days.map((day) => (
          <section className="plan-section" key={day.date}>
            <div className="plan-section-head">
              <h2>{shortDay(day.date, plan.today)}</h2>
              <span>{day.items.length}</span>
            </div>
            <div className="plan-list">
              <ul>
                {day.items.map((task) => (
                  <li className="plan-row" key={task.id}>
                    <span className="plan-row-check">
                      <Pad look="done" size={20} />
                    </span>
                    <button
                      type="button"
                      className="plan-row-main"
                      onClick={() => onOpen(task)}
                    >
                      <span className="plan-row-title">{task.title}</span>
                      <span className="plan-row-meta">
                        <strong>{taskLabel(task)}</strong>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </div>
    </>
  );
};
