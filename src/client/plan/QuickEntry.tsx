import { type FormEvent, useState } from "react";
import type { TaskPriority, TaskState } from "../../shared/types.js";
import { parseEntry } from "./planText.js";

/** One line for something to do, or something that is done already. */
export const QuickEntry = ({
  isBusy,
  onAdd,
}: {
  isBusy: boolean;
  /** Whether it was added; the text stays when it was not. */
  onAdd: (entry: {
    title: string;
    priority?: TaskPriority;
    state?: TaskState;
  }) => Promise<boolean>;
}) => {
  const [text, setText] = useState("");
  const add = async (state?: TaskState) => {
    const entry = parseEntry(text);
    if (!entry.title || isBusy) return;
    if (await onAdd({ ...entry, ...(state ? { state } : {}) })) setText("");
  };
  return (
    <form
      className="plan-entry"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        void add();
      }}
    >
      <input
        aria-label="New task"
        placeholder="Something to do, or done"
        autoComplete="off"
        enterKeyHint="done"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" disabled={isBusy}>
        Add
      </button>
      <button
        type="button"
        className="is-primary"
        disabled={isBusy}
        onClick={() => void add("done")}
      >
        Did it
      </button>
    </form>
  );
};
