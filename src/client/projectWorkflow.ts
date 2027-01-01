import {
  type BoardColumn,
  boardColumns,
  type IdeaStatus,
  type Project,
  simpleColumns,
} from "../shared/types.js";

type WithWorkflow = Pick<Project, "workflow"> | null | undefined;

/** A project with To do, Doing and Done, without refinement and without workers. */
export const isSimpleProject = (project: WithWorkflow) =>
  project?.workflow === "simple";

export const columnsOf = (project: WithWorkflow): readonly BoardColumn[] =>
  isSimpleProject(project) ? simpleColumns : boardColumns;

const agentLabels: Record<BoardColumn, string> = {
  ready: "Ready",
  planned: "Planned",
  in_progress: "In Progress",
  review: "Review",
  pr_ready: "PR ready",
  done: "Done",
};

/** What a column is called on the project's board. */
export const columnLabel = (project: WithWorkflow, column: BoardColumn) => {
  if (isSimpleProject(project)) {
    if (column === "ready") return "To do";
    if (column === "in_progress") return "Doing";
  }
  return agentLabels[column];
};

/** What the task form offers as a status: a simple project has no refinement. */
export const statusOptions = (
  project: WithWorkflow,
  all: readonly IdeaStatus[],
): { value: IdeaStatus; label: string }[] =>
  isSimpleProject(project)
    ? [
        { value: "ready", label: "on the board" },
        { value: "denied", label: "dropped" },
      ]
    : all.map((status) => ({ value: status, label: status }));
