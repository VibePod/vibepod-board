import { useCallback, useEffect, useRef, useState } from "react";
import type { Idea, PersonalPlan, PlanTaskPage } from "../../shared/types.js";
import { api, isConflict } from "../api.js";

/** Pages that were open before, so that going back to one shows it at once. */
export type SeenPages = Map<string, PlanTaskPage>;

/**
 * One task with its text. It is read again whenever the plan is, and its
 * details can be changed: a tick shows at once and is saved behind it, one
 * after the other, each on top of the version the last one left.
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
  const current = useRef(key);
  current.current = key;

  const show = useCallback(
    (fresh: PlanTaskPage) => {
      seen.set(fresh.task.key, fresh);
      updatedAt.current = fresh.idea.updatedAt;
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
        // Another task may be open by now, and a tick on its way is newer than this.
        if (current.current !== key || (saving.current > 0 && !force)) return;
        show(fresh);
        setError("");
      } catch (err) {
        if (current.current !== key) return;
        setError(err instanceof Error ? err.message : "Failed to load task");
      }
    },
    [key, show],
  );

  useEffect(() => {
    setPage(seen.get(key) ?? null);
    setError("");
  }, [key, seen]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed plan asks for a fresh page
  useEffect(() => {
    void load();
  }, [load, plan]);

  const saveDetails = (details: string) => {
    if (!page) return;
    const { id } = page.idea;
    const showDetails = (idea: Idea) =>
      setPage((shown) =>
        shown?.idea.id === idea.id ? { ...shown, idea } : shown,
      );
    showDetails({ ...page.idea, details });
    saving.current += 1;
    queue.current = queue.current
      .then(async () => {
        const { item } = await api<{ item: Idea }>(`/api/ideas/${id}`, {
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
        showDetails(item);
        onSaved();
      })
      .catch(async (err) => {
        saving.current -= 1;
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

  return {
    page: page?.task.key === key || page?.task.id === key ? page : null,
    error,
    saveDetails,
  };
};
