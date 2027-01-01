import { useMediaQuery } from "@mantine/hooks";
import { CircleCheckBig, Crosshair, ListChecks, Sun } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { PlanTask, Project } from "../../shared/types.js";
import type { PlanView } from "../navigation.js";
import { DonePage } from "./DonePage.js";
import { FocusPage } from "./FocusPage.js";
import { PlanPage } from "./PlanPage.js";
import {
  browserTimeZone,
  PlanSettingsDialog,
  PlanSetup,
} from "./PlanSettings.js";
import { QuickEntry } from "./QuickEntry.js";
import { TaskPage } from "./TaskPage.js";
import { TaskSheet } from "./TaskSheet.js";
import { TodayPage } from "./TodayPage.js";
import { usePlan } from "./usePlan.js";
import type { SeenPages } from "./useTaskPage.js";
import "./plan.css";

/** Where the pages get a top of their own and the tabs go to the bottom. */
export const phonePlanQuery = "(max-width: 900px)";

const toastMs = 8000;

const tabs: { view: PlanView; label: string; icon: ReactNode }[] = [
  { view: "focus", label: "Focus", icon: <Crosshair size={22} /> },
  { view: "today", label: "Today", icon: <Sun size={22} /> },
  { view: "plan", label: "Plan", icon: <ListChecks size={22} /> },
  { view: "done", label: "Done", icon: <CircleCheckBig size={22} /> },
];

export const planViewNames = Object.fromEntries(
  tabs.map(({ view, label }) => [view, label]),
) as Record<PlanView, string>;

/** Typing and dialogs keep their keys. */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/**
 * The four pages of the personal plan and the page of a single task. They read
 * and write the plan themselves; the rest of the board only hears that
 * something changed.
 */
export const PlanPages = ({
  view,
  taskKey,
  from,
  projects,
  boardVersion,
  onView,
  onTask,
  onBack,
  onProjects,
  onEdit,
  onChanged,
}: {
  view: PlanView;
  /** The task that is open on its own page. */
  taskKey: string;
  /** The page it was opened from. */
  from: PlanView;
  projects: Project[];
  /** Counts the loads of the board: a task saved in its dialog changes the plan as well. */
  boardVersion: number;
  onView: (view: PlanView) => void;
  /** Opens a task. Going from one of the three to another takes the place of the first, so
   * that one step back still leads to the page both came from. */
  onTask: (key: string, options?: { replace: boolean }) => void;
  onBack: () => void;
  onProjects: () => void;
  onEdit: (task: PlanTask) => void;
  onChanged: () => void;
}) => {
  const isPhone =
    useMediaQuery(phonePlanQuery, false, { getInitialValueInEffect: false }) ??
    false;
  const actions = usePlan(onChanged);
  const { plan, error, toast, isBusy, reload } = actions;
  const [selected, setSelected] = useState<PlanTask | null>(null);
  const [showsSettings, setShowsSettings] = useState(false);
  const seen = useRef<SeenPages>(new Map()).current;

  const shownVersion = useRef(boardVersion);
  useEffect(() => {
    if (shownVersion.current === boardVersion) return;
    shownVersion.current = boardVersion;
    void reload();
  }, [boardVersion, reload]);

  // Days begin and end where the planner lives. The first visit says where that is.
  const savedZone = useRef(false);
  useEffect(() => {
    if (!plan || plan.settings.timeZone || savedZone.current) return;
    savedZone.current = true;
    void actions.saveSettings({ timeZone: browserTimeZone() });
  }, [plan, actions.saveSettings]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: every toast gets its own time
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(actions.clearToast, toastMs);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: another page starts at its top, without the old error
  useEffect(() => {
    window.scrollTo?.(0, 0);
    actions.clearError();
  }, [view, taskKey]);

  const openTask = (task: PlanTask) => {
    setSelected(null);
    onTask(task.key, { replace: taskKey !== "" });
  };

  const keys = useRef((_event: KeyboardEvent) => {});
  keys.current = (event) => {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      isTyping(event.target) ||
      selected ||
      showsSettings ||
      document.querySelector('[role="dialog"]')
    ) {
      return;
    }
    if (event.key === "Escape" && taskKey) {
      onBack();
      return;
    }
    const number = Number(event.key);
    const task = plan?.big3.find(
      (item) => item.position === number && item.state !== "done",
    );
    if (task && task.key !== taskKey) openTask(task);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const changeState = async (task: PlanTask, state: PlanTask["state"]) => {
    setSelected(null);
    const done = await actions.setState(task, state);
    // A finished task needs no page any more; the toast can still take it back.
    if (done && state === "done" && taskKey) onBack();
  };
  const finish = (task: PlanTask) => void changeState(task, "done");

  const setup = plan && !plan.settings.project && (
    <PlanSetup
      projects={projects}
      isBusy={isBusy}
      onSave={actions.saveSettings}
      onProjects={onProjects}
    />
  );

  return (
    <div
      className={`plan-pages${view === "focus" ? " is-dark" : ""}${taskKey ? " has-task" : ""}`}
    >
      {error && !showsSettings && (
        <p className="plan-alert is-floating" role="alert">
          {error}
          <button type="button" onClick={actions.clearError}>
            Close
          </button>
        </p>
      )}
      {!plan && !error && <p className="plan-loading">Loading the plan...</p>}
      {plan && (
        <div className="plan-view">
          {taskKey ? (
            <TaskPage
              key={taskKey}
              taskKey={taskKey}
              plan={plan}
              seen={seen}
              projects={projects}
              isPhone={isPhone}
              isBusy={isBusy}
              backTo={planViewNames[from]}
              onBack={onBack}
              onSwitch={openTask}
              onPlan={setSelected}
              onState={(task, state) => void changeState(task, state)}
              onEdit={onEdit}
              onSaved={() => {
                onChanged();
                void actions.reload();
              }}
            />
          ) : view === "focus" ? (
            <FocusPage
              plan={plan}
              isPhone={isPhone}
              onOpen={openTask}
              onPick={() => onView("plan")}
            />
          ) : view === "today" ? (
            <TodayPage
              plan={plan}
              isPhone={isPhone}
              setup={setup}
              onFinish={finish}
              onSelect={setSelected}
              onOpen={openTask}
              onPick={() => onView("plan")}
              onProjects={onProjects}
            />
          ) : view === "plan" ? (
            <PlanPage
              plan={plan}
              isPhone={isPhone}
              setup={setup}
              isBusy={isBusy}
              onFinish={finish}
              onSelect={setSelected}
              onKeep={(task) => void actions.move(task, "this_week")}
              onKeepInLater={(task) => void actions.move(task, "later")}
              onDrop={(task) => void actions.drop(task)}
              onProjects={onProjects}
              onSettings={() => setShowsSettings(true)}
            />
          ) : (
            <DonePage
              plan={plan}
              isPhone={isPhone}
              onOpen={openTask}
              onProjects={onProjects}
            />
          )}
        </div>
      )}
      {!taskKey && (
        <div className="plan-foot">
          {plan?.settings.project && view !== "focus" && (
            <QuickEntry isBusy={isBusy} onAdd={actions.add} />
          )}
          {isPhone && (
            <nav className="plan-tabs" aria-label="Plan">
              {tabs.map((tab) => (
                <button
                  key={tab.view}
                  type="button"
                  aria-current={tab.view === view ? "page" : undefined}
                  onClick={() => onView(tab.view)}
                >
                  {tab.icon}
                  {tab.label}
                </button>
              ))}
            </nav>
          )}
        </div>
      )}
      {toast && (
        <div className="plan-toast" role="status">
          <span>{toast.text}</span>
          {toast.undo && (
            <button type="button" disabled={isBusy} onClick={actions.undo}>
              Undo
            </button>
          )}
        </div>
      )}
      {plan && (
        <>
          <TaskSheet
            task={selected}
            plan={plan}
            projects={projects}
            isPhone={isPhone}
            isBusy={isBusy}
            showOpen={!taskKey}
            onClose={() => setSelected(null)}
            onOpen={openTask}
            onMove={(task, place) => {
              setSelected(null);
              void actions.move(task, place);
            }}
            onSwap={(task, place, leaving) => {
              setSelected(null);
              void actions.swap(task, place, leaving);
            }}
            onState={(task, state) => void changeState(task, state)}
          />
          <PlanSettingsDialog
            opened={showsSettings}
            plan={plan}
            projects={projects}
            error={error}
            isBusy={isBusy}
            onClose={() => setShowsSettings(false)}
            onSave={actions.saveSettings}
          />
        </>
      )}
    </div>
  );
};
