import { useCallback, useEffect, useRef, useState } from "react";
import type {
  PersonalPlan,
  PlanSettings,
  PlanSlot,
  PlanTask,
  TaskPriority,
  TaskState,
} from "../../shared/types.js";
import { api } from "../api.js";
import { createLoadOrder } from "../loadOrder.js";
import { slotNames } from "./planText.js";

/** How often the plan is read again while it is on the screen, so that it follows what
 * agents and other devices change, and the day. */
const refreshMs = 60_000;

export type GivenSlot = Exclude<PlanSlot, "left_over"> | "none";

type Move = {
  task: string;
  slot: GivenSlot;
  position?: number;
  replace?: string;
};

type PlanChange = { items: PlanTask[]; plan: PersonalPlan };

export type Toast = { text: string; undo?: () => Promise<unknown> };

const post = (path: string, item: object | object[]) =>
  api<PlanChange>(`/api/plan/${path}`, {
    method: "POST",
    body: JSON.stringify({ items: [item].flat() }),
  });

/** The move that puts a task back where it was. The week a left over task was planned for is
 * gone, so that one stays in this week. */
const moveBack = (before: PlanTask): Move => ({
  task: before.id,
  slot: before.slot === "left_over" ? "this_week" : (before.slot ?? "none"),
  ...(before.slot === "big3" && before.position
    ? { position: before.position }
    : {}),
});

/**
 * The plan and everything the pages do with it. Each action answers with the
 * plan after it, and leaves a toast that can take it back.
 */
export const usePlan = (onChanged: () => void) => {
  const [plan, setPlan] = useState<PersonalPlan | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // A read that was under way while something was written is older than the answer to that.
  const order = useRef(createLoadOrder()).current;
  const changedRef = useRef(onChanged);
  changedRef.current = onChanged;

  const reload = useCallback(async () => {
    const ticket = order.start();
    try {
      const fresh = await api<PersonalPlan>("/api/plan");
      if (order.apply(ticket)) setPlan(fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load the plan");
    }
  }, [order]);

  useEffect(() => {
    void reload();
    const refresh = () => {
      if (document.visibilityState !== "hidden") void reload();
    };
    const timer = window.setInterval(refresh, refreshMs);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  /** Runs one action. Its toast replaces the one before, and an error takes its place. */
  const act = async (
    action: () => Promise<PlanChange | undefined>,
    done?: (change: PlanChange | undefined) => Toast | null,
  ): Promise<boolean> => {
    setIsBusy(true);
    setError("");
    setToast(null);
    const ticket = order.start();
    try {
      const change = await action();
      changedRef.current();
      if (!change) await reload();
      else if (order.apply(ticket)) setPlan(change.plan);
      setToast(done?.(change) ?? null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "That did not work");
      await reload();
      return false;
    } finally {
      setIsBusy(false);
    }
  };

  const undo = () => {
    const back = toast?.undo;
    if (!back) return;
    void act(async () => {
      await back();
      return undefined;
    });
  };

  /** Puts the card back into the exact column it came from: for the task of an agent "doing"
   * can be Review or PR ready. */
  const restore = async (before: PlanTask, after: PlanTask | undefined) => {
    if (before.column) {
      await api(`/api/board/${before.id}`, {
        method: "PATCH",
        body: JSON.stringify({ column: before.column }),
      });
    } else {
      await post("states", { task: before.id, state: before.state });
    }
    if (after?.slot !== before.slot) await post("moves", moveBack(before));
  };

  const setState = (task: PlanTask, state: TaskState) =>
    act(
      () => post("states", { task: task.id, state }),
      (change) => ({
        text: `${task.key} ${state === "done" ? "is done" : state === "doing" ? "is in Doing" : "is paused"}`,
        undo: () => restore(task, change?.items[0]),
      }),
    );

  const move = (task: PlanTask, slot: GivenSlot) =>
    act(
      () => post("moves", { task: task.id, slot }),
      () => ({
        text:
          slot === "none"
            ? `${task.key} is out of the plan`
            : task.slot === slot
              ? `${task.key} stays in ${slotNames[slot]}`
              : `${task.key} moved to ${slotNames[slot]}`,
        undo: () => post("moves", moveBack(task)),
      }),
    );

  /** BIG 3 or BIG 5 is full: `leaving` goes back to this week and the task takes its place. */
  const swap = (task: PlanTask, slot: "big3" | "big5", leaving: PlanTask) =>
    act(
      () => post("moves", { task: task.id, slot, replace: leaving.id }),
      () => ({
        text: `${task.key} is in ${slotNames[slot]}, ${leaving.key} in This week`,
        undo: () =>
          // First out, so that the other one finds its place free.
          post("moves", [moveBack(task), moveBack(leaving)]),
      }),
    );

  const add = (entry: {
    title: string;
    priority?: TaskPriority;
    state?: TaskState;
  }) =>
    act(
      () => post("tasks", entry),
      (change) => {
        const added = change?.items[0];
        if (!added) return null;
        return {
          text:
            added.state === "done"
              ? `${added.key} logged as done today`
              : `${added.key} added to This week`,
          undo: () => api(`/api/ideas/${added.id}`, { method: "DELETE" }),
        };
      },
    );

  /** Nobody wants it any more. It keeps its record, as a denied task. */
  const drop = (task: PlanTask) =>
    act(
      async () => {
        await api(`/api/ideas/${task.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "denied" }),
        });
        return undefined;
      },
      () => ({
        text: `${task.key} dropped`,
        undo: () => post("states", { task: task.id, state: "todo" }),
      }),
    );

  const saveSettings = (
    changes: Partial<Omit<PlanSettings, "project">> & { project?: string },
  ) =>
    act(async () => {
      await api("/api/plan/settings", {
        method: "PATCH",
        body: JSON.stringify(changes),
      });
      return undefined;
    });

  return {
    plan,
    error,
    toast,
    isBusy,
    reload,
    undo,
    setState,
    move,
    swap,
    add,
    drop,
    saveSettings,
    clearToast: () => setToast(null),
    clearError: () => setError(""),
  };
};

export type PlanActions = ReturnType<typeof usePlan>;
