import { useCallback, useEffect, useRef, useState } from "react";
import type { Idea, PersonalPlan, PlanTaskPage } from "../../shared/types.js";
import { api, isConflict } from "../api.js";

/** Pages that were open before, so that going back to one shows it at once. */
export type SeenPages = Map<string, PlanTaskPage>;

/**
 * One task with its text. It is read again whenever the plan is, and its
 * details can be changed: a tick shows at once and is saved behind it, one
 * after the other, each on top of the version the last one left.
 *
 * It serves one task for good. Another task needs a page of its own (`key`), so
 * that what is still being saved for the first one stays with that one.
 */
export const useTaskPage = (
  key: string,
  plan: PersonalPlan,
  seen: SeenPages,
  onSaved: () => void,
) => {
  const [page, setPage] = useState<PlanTaskPage | null>(seen.get(key) ?? null);
  const [error, setError] = useState("");
  const saving = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const updatedAt = useRef("");
  // Counts the saves that failed. What was ticked before one is based on a text
  // that does not hold any more.
  const failures = useRef(0);

  const show = useCallback(
    (fresh: PlanTaskPage) => {
      seen.set(fresh.task.key, fresh);
      setPage(fresh);
    },
    [seen],
  );

  const load = useCallback(
    async (force = false) => {
      try {
        const fresh = await api<PlanTaskPage>(
          `/api/plan/tasks/${encodeURIComponent(key)}`,
        );
        // A tick on its way is newer than this.
        if (saving.current > 0 && !force) return;
        updatedAt.current = fresh.idea.updatedAt;
        show(fresh);
        setError("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load task");
      }
    },
    [key, show],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed plan asks for a fresh page
  useEffect(() => {
    void load();
  }, [load, plan]);

  const saveDetails = (details: string) => {
    if (!page) return;
    const { task, idea } = page;
    const showIdea = (changed: Idea) =>
      show({ ...(seen.get(task.key) ?? page), idea: changed });
    showIdea({ ...idea, details });
    saving.current += 1;
    const before = failures.current;
    queue.current = queue.current
      .then(async () => {
        if (failures.current !== before) {
          saving.current -= 1;
          return;
        }
        const { item } = await api<{ item: Idea }>(`/api/ideas/${idea.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            details,
            expectedUpdatedAt: updatedAt.current,
          }),
        });
        updatedAt.current = item.updatedAt;
        saving.current -= 1;
        // Later ticks are on the screen already and would flicker back.
        if (saving.current > 0) return;
        showIdea(item);
        onSaved();
      })
      .catch(async (err) => {
        saving.current -= 1;
        failures.current += 1;
        await load(true);
        setError(
          isConflict(err)
            ? "The task was changed elsewhere, so that was not saved. This is how it reads now."
            : err instanceof Error
              ? err.message
              : "Failed to save",
        );
      });
  };

  return { page, error, saveDetails };
};
