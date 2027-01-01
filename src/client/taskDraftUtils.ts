import type { Idea, IdeaStatus, TaskPriority } from "../shared/types.js";
import { formatListField, parseListField } from "./formUtils.js";
import { fromDateTimeInput, toDateTimeInput } from "./taskDates.js";
import { formatTaskId } from "./taskIdentity.js";

export type TaskDraft = {
  id?: string;
  taskId?: string;
  title: string;
  description: string;
  labels: string[];
  acceptanceCriteria: string;
  dependsOn: string[];
  repositoryLocalPath: string;
  repositoryRemoteUrl: string;
  githubIssueUrl: string;
  assignee: string;
  priority: TaskPriority | "";
  /** As the date fields hold them, in the reader's time zone. */
  dueAt: string;
  closesAt: string;
  status: IdeaStatus;
};

export const emptyTaskDraft = (): TaskDraft => ({
  title: "",
  description: "",
  labels: [],
  acceptanceCriteria: "",
  dependsOn: [],
  repositoryLocalPath: "",
  repositoryRemoteUrl: "",
  githubIssueUrl: "",
  assignee: "",
  priority: "",
  dueAt: "",
  closesAt: "",
  status: "idea",
});

export const taskToDraft = (idea: Idea, projectKey?: string): TaskDraft => ({
  id: idea.id,
  ...(projectKey ? { taskId: formatTaskId(projectKey, idea.taskNumber) } : {}),
  title: idea.title,
  description: [idea.summary.trim(), idea.details.trim()]
    .filter((part, index, parts) => part && parts.indexOf(part) === index)
    .join("\n\n"),
  labels: [...idea.labels],
  acceptanceCriteria: formatListField(idea.acceptanceCriteria),
  dependsOn: [...idea.dependsOn],
  repositoryLocalPath: idea.repositoryLocalPath ?? "",
  repositoryRemoteUrl: idea.repositoryRemoteUrl ?? "",
  githubIssueUrl: idea.githubIssueUrl ?? "",
  assignee: idea.assignee ?? "",
  priority: idea.priority ?? "",
  dueAt: toDateTimeInput(idea.dueAt),
  closesAt: toDateTimeInput(idea.closesAt),
  status: idea.status,
});

/** Only the dates that differ from what the form was opened with: a date field holds
 * minutes and no offset, so sending back an untouched date could move it. */
const changedDates = (draft: TaskDraft, opened?: TaskDraft | null) => ({
  ...(draft.dueAt === opened?.dueAt
    ? {}
    : { dueAt: fromDateTimeInput(draft.dueAt) }),
  ...(draft.closesAt === opened?.closesAt
    ? {}
    : { closesAt: fromDateTimeInput(draft.closesAt) }),
});

/** The draft as the API takes it; `opened` is the draft an existing task started from. */
export const taskDraftToIdeaPayload = (
  draft: TaskDraft,
  opened?: TaskDraft | null,
) => ({
  title: draft.title,
  summary: "",
  details: draft.description,
  labels: [...draft.labels],
  acceptanceCriteria: parseListField(draft.acceptanceCriteria),
  dependsOn: [...draft.dependsOn],
  repositoryLocalPath: draft.repositoryLocalPath,
  repositoryRemoteUrl: draft.repositoryRemoteUrl,
  githubIssueUrl: draft.githubIssueUrl.trim(),
  assignee: draft.assignee,
  priority: draft.priority,
  ...changedDates(draft, opened),
});
