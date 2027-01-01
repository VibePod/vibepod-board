import { ChevronLeft, ExternalLink, Pencil } from "lucide-react";
import { type FormEvent, useState } from "react";
import type { PersonalPlan, PlanTask, Project } from "../../shared/types.js";
import { formatDateTime } from "../dateTime.js";
import { InlineMarkdown, MarkdownText } from "../Markdown.js";
import { columnLabel } from "../projectWorkflow.js";
import { Pad } from "./Pad.js";
import { sinceDay, slotNames, statusLine, taskLabel } from "./planText.js";
import { addStep, parseSteps, tickStep, withoutSteps } from "./steps.js";
import { type SeenPages, useTaskPage } from "./useTaskPage.js";

/** The details of a task as name and value; what it does not have is left out. */
export const taskFacts = (
  task: PlanTask,
  today: string,
  project?: Project,
): [string, string][] => {
  const facts: [string, string | undefined][] = [
    ["Do by", task.dueAt && formatDateTime(task.dueAt)],
    ["Closes", task.closesAt && formatDateTime(task.closesAt)],
    [
      "Planned",
      task.slot &&
        `${slotNames[task.slot]}, since ${sinceDay(task.since, today)}`,
    ],
    [
      "Project",
      project &&
        `${project.title}${task.column ? `, ${columnLabel(project, task.column)}` : ""}`,
    ],
    ["Held by", task.assignee],
    ["Done", task.completedAt && formatDateTime(task.completedAt)],
  ];
  return facts.filter((fact): fact is [string, string] => Boolean(fact[1]));
};

/** Whether somebody can start or pause it here. In Review and PR ready it is the agents' and
 * the reviewer's turn. */
export const canPause = (task: PlanTask) =>
  task.column !== "review" && task.column !== "pr_ready";

const StepList = ({
  details,
  onChange,
}: {
  details: string;
  onChange: (details: string) => void;
}) => {
  const [text, setText] = useState("");
  const steps = parseSteps(details);
  const next = steps.find((step) => !step.done);
  const done = steps.filter((step) => step.done).length;
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    onChange(addStep(details, text));
    setText("");
  };
  return (
    <section className="task-steps">
      <div className="plan-section-head">
        <h2>Steps</h2>
        <span>
          {steps.length > 0 ? `${done} of ${steps.length} done` : "none yet"}
        </span>
      </div>
      <div className="plan-list">
        {steps.length > 0 && (
          <ul>
            {steps.map((step) => (
              <li key={step.line}>
                {/* biome-ignore lint/a11y/useSemanticElements: the pad is the check mark */}
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={step.done}
                  className={`task-step${step.done ? " is-done" : step === next ? " is-next" : ""}`}
                  onClick={() =>
                    onChange(tickStep(details, step.line, !step.done))
                  }
                >
                  <Pad look={step.done ? "done" : "open"} size={26} />
                  <span>{step.text}</span>
                  {step === next && <em>Next</em>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="task-add-step" onSubmit={add}>
          <input
            aria-label="New step"
            placeholder="Add a step"
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <button type="submit">Add</button>
        </form>
      </div>
    </section>
  );
};

/** A task on a page of its own: its steps, what to know about it, and how it goes on. */
export const TaskPage = ({
  taskKey,
  plan,
  seen,
  projects,
  isPhone,
  isBusy,
  backTo,
  onBack,
  onSwitch,
  onPlan,
  onState,
  onEdit,
  onSaved,
}: {
  taskKey: string;
  plan: PersonalPlan;
  seen: SeenPages;
  projects: Project[];
  isPhone: boolean;
  isBusy: boolean;
  /** The page one came from. */
  backTo: string;
  onBack: () => void;
  onSwitch: (task: PlanTask) => void;
  /** Opens the dialog that gives the task its place. */
  onPlan: (task: PlanTask) => void;
  onState: (task: PlanTask, state: PlanTask["state"]) => void;
  onEdit: (task: PlanTask) => void;
  onSaved: () => void;
}) => {
  const { page, error, saveDetails } = useTaskPage(
    taskKey,
    plan,
    seen,
    onSaved,
  );
  const three = plan.big3.filter((task) => task.state !== "done");
  // The plan knows a BIG 3 task already, so its heading needs no waiting.
  const task = page?.task ?? plan.big3.find((item) => item.key === taskKey);
  const inThree = three.some((item) => item.key === taskKey);
  const project = projects.find((item) => item.id === task?.projectId);
  const status = task && statusLine(task, plan.today);
  const notes = page && withoutSteps(page.idea.details);
  const summary = page?.idea.summary.trim();

  const switcher = inThree && (
    // biome-ignore lint/a11y/useSemanticElements: these are buttons and no form fields
    <div className="task-switch" role="group" aria-label="Your three tasks">
      {three.map((item) => {
        const isCurrent = item.key === taskKey;
        const line = statusLine(item, plan.today);
        return (
          <button
            key={item.key}
            type="button"
            className={isCurrent ? "is-current" : ""}
            aria-current={isCurrent ? "page" : undefined}
            aria-label={`Task ${item.position}: ${item.title}`}
            onClick={() => onSwitch(item)}
          >
            <Pad
              look={isCurrent ? "current" : "number"}
              number={item.position}
              size={isPhone ? 38 : 46}
            />
            {!isPhone && (
              <span>
                <strong>{item.title}</strong>
                <span className={line.late ? "is-late" : ""}>{line.text}</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <article className="task-page" aria-label={task?.title ?? taskKey}>
      <div className="task-bar">
        <button type="button" className="task-back" onClick={onBack}>
          <ChevronLeft size={22} aria-hidden="true" />
          {backTo}
        </button>
        {switcher}
      </div>
      <div className="task-sheet">
        <header className="task-head">
          {task && (
            <div>
              <strong>{taskLabel(task)}</strong>
              <span className={status?.late ? "is-late" : ""}>
                {status?.text}
              </span>
            </div>
          )}
          <h1>{task?.title ?? taskKey}</h1>
        </header>
        <div className="task-body">
          {error && (
            <p className="plan-alert" role="alert">
              {error}
            </p>
          )}
          {page && (
            <>
              <StepList details={page.idea.details} onChange={saveDetails} />
              <div className="task-side">
                {(summary || notes || page.notes.length > 0) && (
                  <section className="task-notes">
                    <h2>Notes</h2>
                    <div className="plan-list">
                      {summary && summary !== notes && (
                        <MarkdownText>{summary}</MarkdownText>
                      )}
                      {notes && <MarkdownText>{notes}</MarkdownText>}
                      {page.notes.map((note) => (
                        <details key={note.id}>
                          <summary>{note.title}</summary>
                          <MarkdownText>{note.content}</MarkdownText>
                        </details>
                      ))}
                    </div>
                  </section>
                )}
                {page.idea.acceptanceCriteria.length > 0 && (
                  <section className="task-notes">
                    <h2>Done when</h2>
                    <div className="plan-list">
                      <ul className="task-criteria">
                        {page.idea.acceptanceCriteria.map((criterion) => (
                          <li key={criterion}>
                            <InlineMarkdown>{criterion}</InlineMarkdown>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </section>
                )}
                <section className="task-facts">
                  <h2>Details</h2>
                  <div className="plan-list">
                    <dl>
                      {taskFacts(page.task, plan.today, project).map(
                        ([name, value]) => (
                          <div key={name}>
                            <dt>{name}</dt>
                            <dd>{value}</dd>
                          </div>
                        ),
                      )}
                    </dl>
                    <div className="task-links">
                      {page.task.state !== "done" && (
                        <button type="button" onClick={() => onPlan(page.task)}>
                          Move
                        </button>
                      )}
                      <button type="button" onClick={() => onEdit(page.task)}>
                        <Pencil size={16} aria-hidden="true" />
                        Edit
                      </button>
                      {page.idea.githubIssueUrl && (
                        <a
                          href={page.idea.githubIssueUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <ExternalLink size={16} aria-hidden="true" />
                          Issue
                        </a>
                      )}
                    </div>
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
        {task && (
          <div className="task-actions">
            {task.state === "done" ? (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onState(task, "todo")}
              >
                Open again
              </button>
            ) : (
              <>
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
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
};
