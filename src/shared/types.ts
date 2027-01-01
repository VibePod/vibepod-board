export const ideaStatuses = ["idea", "refining", "ready", "denied"] as const;
export const boardColumns = [
  "ready",
  "planned",
  "in_progress",
  "review",
  "pr_ready",
  "done",
] as const;
export const documentKinds = ["execution_plan", "design", "notes"] as const;

export const taskPriorities = ["A", "B", "C"] as const;
export type TaskPriority = (typeof taskPriorities)[number];

export type IdeaStatus = (typeof ideaStatuses)[number];
export type BoardColumn = (typeof boardColumns)[number];
/** The columns of a simple project. */
export const simpleColumns = ["ready", "in_progress", "done"] as const;
export type DocumentKind = (typeof documentKinds)[number];

/** `simple` is a board with To do, Doing and Done, for work people do themselves. */
export type ProjectWorkflow = "agents" | "simple";

export type Project = {
  id: string;
  key: string;
  title: string;
  summary: string;
  /** Left out by older servers, which only know `agents`. */
  workflow?: ProjectWorkflow;
  /** Approvals from distinct reviewers a task's head commit needs to move to PR ready. */
  requiredApprovals?: number;
  /** Rework verdicts in a row after which a task is blocked for a human. */
  maxReviewRounds?: number;
  /** Set while the project is archived: out of the active views and read-only. */
  archivedAt?: string | null;
  /** How much the project holds, as the project list reports it. */
  taskCount?: number;
  cardCount?: number;
  createdAt: string;
  updatedAt: string;
};

export type DeletedProject = {
  id: string;
  key: string;
  title: string;
};

export type Idea = {
  id: string;
  projectId: string;
  taskNumber: number;
  title: string;
  summary: string;
  details: string;
  status: IdeaStatus;
  labels: string[];
  acceptanceCriteria: string[];
  /** Tasks that must be finished before this one can start. */
  dependsOn: string[];
  /** Tasks that wait for this one; derived from the dependency graph. */
  blocks: string[];
  /** Subset of dependsOn that is not done or denied yet; derived. */
  blockedBy: string[];
  githubIssueUrl?: string;
  githubIssueNumber?: number;
  /** `owner/repo` of the linked issue. */
  githubRepository?: string;
  githubIssueState?: "open" | "closed";
  /** The issue's `updated_at` as of the last sync. */
  githubIssueUpdatedAt?: string;
  githubSyncedAt?: string;
  repositoryLocalPath?: string;
  repositoryRemoteUrl?: string;
  /**
   * Free text naming whoever holds the task, by convention an agent naming
   * itself, such as `Claude::Subagent101::Worktree12`. No format is enforced.
   */
  assignee?: string;
  priority?: TaskPriority;
  /** When its owner wants to have it done. */
  dueAt?: string;
  /** The real deadline, after which it is too late. */
  closesAt?: string;
  readinessScore?: number;
  readinessReason?: string;
  readinessEvaluatedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type BoardCard = {
  reviewState?: ReviewState;
  id: string;
  projectId: string;
  title: string;
  details: string;
  column: BoardColumn;
  branchName?: string;
  ideaId?: string;
  githubIssueUrl?: string;
  githubIssueNumber?: number;
  githubPrUrl?: string;
  githubPrNumber?: number;
  githubPrRepository?: string;
  githubPrState?: "open" | "closed" | "merged";
  githubPrDraft?: boolean;
  githubPrBase?: string;
  githubPrSyncedAt?: string;
  /** The pull request title and markdown description suggested at hand-over. */
  suggestedPrTitle?: string;
  suggestedPrBody?: string;
  suggestedPrBy?: string;
  suggestedPrAt?: string;
  repositoryLocalPath?: string;
  repositoryRemoteUrl?: string;
  labels: string[];
  /** Task ids the linked task depends on; derived from the dependency graph. */
  dependsOn: string[];
  /** Subset of dependsOn that is not done or denied yet; derived. */
  blockedBy: string[];
  /** Mirrors the linked task's assignee; see `Idea.assignee`. */
  assignee?: string;
  /** Read from the linked task. */
  priority?: TaskPriority;
  dueAt?: string;
  closesAt?: string;
  /** When the card came to done; only done cards have it. */
  completedAt?: string;
  readinessScore?: number;
  readinessReason?: string;
  readinessEvaluatedAt?: string;
  /** Set once a done card is archived: it leaves the board but keeps its task. */
  archivedAt?: string;
  /**
   * An automated claim: the assignee took the task at `claimedAt` and holds it
   * until `claimExpiresAt` unless the claim is renewed.
   */
  claimedAt?: string;
  claimExpiresAt?: string;
  /** Failed automated attempts since the card was last put in Planned by hand. */
  attempts?: number;
  /** A blocked card stays in Planned and is skipped by automated claims. */
  blockedAt?: string;
  blockedReason?: string;
  /** The agent's question while the task waits for an answer; it is blocked meanwhile. */
  question?: string;
  /** The commit the last hand-over put up for review, and when; reviews are bound to it. */
  headSha?: string;
  handedOverAt?: string;
  /** Rework verdicts in a row since the card was last moved by hand or approved. */
  reviewRounds?: number;
  createdAt: string;
  updatedAt: string;
};

export const taskEventKinds = [
  "claimed",
  "handed_over",
  "failed",
  "blocked",
  "released",
  "expired",
  "claim_ended",
  "unblocked",
  "cancelled",
  "question",
  "answer",
  "feedback",
  "review_started",
  "approved",
  "rework_requested",
  "review_ended",
  "pr_opened",
  "pr_linked",
  "pr_unlinked",
] as const;

export type TaskEventKind = (typeof taskEventKinds)[number];

/** One entry of a task's automation history. */
export type TaskEvent = {
  id: string;
  ideaId: string;
  kind: TaskEventKind;
  actor?: string;
  message: string;
  createdAt: string;
};

export const workerStates = ["idle", "working", "paused", "offline"] as const;
export const workerSteps = [
  "preparing_workspace",
  "agent_running",
  "verifying",
  "handing_over",
] as const;

/** idle, working or paused as reported; offline once the heartbeats stopped. */
export type WorkerState = (typeof workerStates)[number];
export type WorkerStep = (typeof workerSteps)[number];

/** An automated runner connected to a project. */
/** What a worker claims tasks for: implementing planned work or reviewing it. */
export type WorkerMode = "implement" | "review";

export type Worker = {
  id: string;
  projectId: string;
  name: string;
  agent: string;
  machine: string;
  mode?: WorkerMode;
  /** A short id of the running worker process, such as its container id. */
  instance?: string;
  status: WorkerState;
  statusReason?: string;
  /** The task being worked on, and since when. */
  taskId?: string;
  taskKey?: string;
  taskTitle?: string;
  step?: WorkerStep;
  taskStartedAt?: string;
  /** The agent container or task running the task, as `vp task logs` takes it. */
  runId?: string;
  startedAt: string;
  lastSeenAt: string;
  stoppedAt?: string;
  /** Asked from the board to stop; cleared once the worker signed off. */
  stopRequestedAt?: string;
};

/** Whether automation of a project is paused from the board. */
export type AutomationState = {
  projectId: string;
  paused: boolean;
  pausedAt?: string;
  reason?: string;
};

/** The workers a removal took out, in their last state. */
export type RemovedWorkersResponse = { items: Worker[] };

export type WorkerListResponse = {
  items: Worker[];
  /** Present when the list is for one project. */
  automation?: AutomationState;
};

export const runOutcomes = [
  "done",
  "failed",
  "timed_out",
  "cancelled",
  "usage_limit",
  "needs_input",
] as const;

export type RunOutcome = (typeof runOutcomes)[number];

export type RunCommit = { sha: string; subject: string };

/** The report of one automated run of a task. */
export type TaskRun = {
  id: string;
  ideaId: string;
  workerId?: string;
  workerName?: string;
  agent?: string;
  kind?: WorkerMode;
  verdict?: ReviewVerdict;
  feedback?: string;
  outcome: RunOutcome;
  summary: string;
  commits: RunCommit[];
  branchName?: string;
  verifyCommand?: string;
  verifyExitCode?: number;
  verifyOutput?: string;
  verifyOutputTruncated: boolean;
  durationSeconds?: number;
  failureReason?: string;
  startedAt?: string;
  finishedAt?: string;
  createdAt: string;
};

export type ReadinessEvent = {
  id: string;
  ideaId: string;
  score: number;
  reason: string;
  createdAt: string;
};

export type BoardColumns = Record<BoardColumn, BoardCard[]>;

export type PlanDocument = {
  id: string;
  projectId: string;
  title: string;
  kind: DocumentKind;
  content: string;
  linkedIdeaIds: string[];
  linkedCardIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type ActivityEvent = {
  id: string;
  type: string;
  message: string;
  createdAt: string;
};

export type BoardData = {
  schemaVersion: 3;
  projects: Project[];
  ideas: Idea[];
  boardCards: BoardCard[];
  readinessEvents: ReadinessEvent[];
  documents: PlanDocument[];
  activity: ActivityEvent[];
};

export type ProjectBundle = {
  /**
   * 2 adds GitHub sync state on tasks, 3 archived board cards, 4 linked pull
   * requests on board cards, 5 suggested pull requests on board cards, 6
   * priority and dates on tasks and completion dates on board cards, 7 the
   * project's workflow; older bundles are still accepted.
   */
  bundleVersion: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  exportedAt: string;
  project: Project;
  ideas: Idea[];
  boardCards: BoardCard[];
  readinessEvents: ReadinessEvent[];
  documents: PlanDocument[];
};

export type ImportProjectOptions = {
  replaceExisting: boolean;
};

export type ImportProjectResult = {
  item: Project;
  replaced: boolean;
};

export type CreateProjectInput = {
  key: string;
  title: string;
  summary?: string;
};

export type UpdateProjectInput = Partial<
  Pick<
    Project,
    "key" | "title" | "summary" | "requiredApprovals" | "maxReviewRounds"
  >
>;

export type CreateIdeaInput = {
  projectId?: string;
  title: string;
  summary?: string;
  details?: string;
  labels?: string[];
  acceptanceCriteria?: string[];
  dependsOn?: string[];
  repositoryLocalPath?: string;
  repositoryRemoteUrl?: string;
  assignee?: string;
  priority?: TaskPriority | "";
  dueAt?: string;
  closesAt?: string;
};

export type UpdateIdeaInput = Partial<
  Pick<
    Idea,
    | "title"
    | "summary"
    | "details"
    | "labels"
    | "acceptanceCriteria"
    | "dependsOn"
    | "status"
    | "repositoryLocalPath"
    | "repositoryRemoteUrl"
    | "githubIssueUrl"
    | "assignee"
    | "dueAt"
    | "closesAt"
  >
> &
  ConcurrencyGuard & {
    /** An empty string clears it, as it clears a date. */
    priority?: TaskPriority | "";
    /** True puts the task on the board, false removes its card. */
    onBoard?: boolean;
    /** Records a readiness score in the same write. */
    readiness?: SetCardReadinessInput;
  };

export type MarkIdeaReadyOptions = {
  readiness?: SetCardReadinessInput;
};

export type CreateBoardCardOptions = {
  githubMode: "local" | "github";
  githubIssueUrl?: string;
  githubIssueNumber?: number;
};

export type UpdateBoardCardInput = Partial<
  Pick<
    BoardCard,
    | "column"
    | "branchName"
    | "details"
    | "repositoryLocalPath"
    | "repositoryRemoteUrl"
    | "assignee"
    | "completedAt"
  >
> &
  ConcurrencyGuard;

export type SetCardReadinessInput = {
  score: number;
  reason: string;
};

export type BatchIdeaUpdate = { id: string } & UpdateIdeaInput;
export type BatchBoardCardUpdate = { id: string } & UpdateBoardCardInput;

/** A batch is applied in one transaction; more than this is refused outright. */
export const batchLimit = 50;

/**
 * `assignee` and `unassigned` widen each other rather than narrowing: asked
 * together they select tasks held by one of the named holders *or* held by
 * nobody, because "mine or free" is the question an agent picking up work asks.
 */
export type AssigneeFilter = {
  assignee?: string[];
  unassigned?: boolean;
};

export type IdeaListFilter = AssigneeFilter & {
  projectId?: string;
  status?: IdeaStatus[];
  updatedSince?: string;
  limit?: number;
  cursor?: string;
};

export type BoardListFilter = AssigneeFilter & {
  projectId?: string;
  column?: BoardColumn[];
  updatedSince?: string;
  limit?: number;
  cursor?: string;
};

export type ReadinessListFilter = {
  projectId?: string;
  tasks?: string[];
  latestOnly?: boolean;
};

export type DocumentListFilter = {
  projectId?: string;
  kind?: DocumentKind[];
  updatedSince?: string;
};

/**
 * Optional guard on a write: when set, the write is refused unless the record
 * still carries this `updatedAt`.
 */
export type ConcurrencyGuard = {
  expectedUpdatedAt?: string;
};

export type CreateDocumentInput = {
  projectId?: string;
  title: string;
  kind?: DocumentKind;
  content?: string;
  linkedIdeaIds?: string[];
  linkedCardIds?: string[];
};

export type UpdateDocumentInput = Partial<
  Pick<
    PlanDocument,
    "title" | "kind" | "content" | "linkedIdeaIds" | "linkedCardIds"
  >
>;

/** A project a token is mapped to, with what the token may do in it. */
export type ApiTokenProject = Pick<Project, "id" | "key" | "title"> & {
  permissions: TokenPermissions;
};

export type PermissionLevel = "none" | "read" | "write";

/** The level a token has in each area, keyed by the area's key. */
export type TokenPermissions = Record<string, PermissionLevel>;

/** One area of the board that a token's permissions cover. */
export type PermissionArea = {
  key: string;
  label: string;
  description: string;
  /** The levels the area offers, lowest first. */
  levels: PermissionLevel[];
  /** The MCP tools each level unlocks; write includes the read tools. */
  readTools: string[];
  writeTools: string[];
};

export type ApiTokenSummary = {
  id: string;
  name: string;
  /** The user the token belongs to; left out for the admin's tokens. */
  owner?: string;
  projects: ApiTokenProject[];
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
};

export type CreateApiTokenInput = {
  name: string;
  projectIds: string[];
  /** One set for every project; full access when omitted. */
  permissions?: TokenPermissions;
  /** A set of its own for single projects, by project id. */
  projectPermissions?: Record<string, TokenPermissions>;
};

export type UpdateApiTokenInput = {
  name?: string;
  /** Replaces the token's projects; a project that stays keeps its permissions. */
  projectIds?: string[];
  /** Replaces the permission set of every project. */
  permissions?: TokenPermissions;
  /** Replaces the permission set of single projects, by project id. */
  projectPermissions?: Record<string, TokenPermissions>;
};

export type CreatedApiTokenResponse = {
  item: ApiTokenSummary;
  token: string;
};

export type AuthRole = "admin" | "user";

export type AuthMeResponse = {
  authenticated: boolean;
  username?: string;
  /** Left out when nobody is signed in. */
  role?: AuthRole;
  /** True while a user has the temporary password: only the password change works. */
  mustChangePassword?: boolean;
};

/** A user as the admin sees them. */
export type UserSummary = {
  id: string;
  username: string;
  /** False blocks sign-in. */
  active: boolean;
  /** True while the password is the temporary one the board generated. */
  mustChangePassword: boolean;
  projectIds: string[];
  createdAt: string;
  lastLoginAt?: string;
  passwordChangedAt?: string;
};

/** A user with a temporary password, which the server sends only this once. */
export type UserCredentialsResponse = {
  item: UserSummary;
  temporaryPassword: string;
};

export type ReviewVerdict =
  | "approve"
  | "rework"
  | "needs_input"
  | "failed"
  | "released";
export type TaskReview = {
  id: string;
  ideaId: string;
  reviewer: string;
  headSha?: string;
  open: boolean;
  verdict?: ReviewVerdict;
  feedback?: string;
  endedReason?: string;
  createdAt: string;
  endedAt?: string;
};
export type ReviewState = {
  taskId: string;
  headSha?: string;
  approvals: number;
  requiredApprovals: number;
  reviewRounds: number;
  maxReviewRounds: number;
  items: TaskReview[];
};

/** How far a task is, as the personal plan shows it, whatever columns its project has. */
export type TaskState = "todo" | "doing" | "done";

/** Where a task is in somebody's plan. `left_over` is for a week that is over; nobody puts
 * a task there. */
export type PlanSlot =
  | "big3"
  | "big5"
  | "this_week"
  | "next_week"
  | "later"
  | "left_over";

/** A checkbox line of the task's details. */
export type TaskStep = { text: string; done: boolean };

export type PlanTask = {
  id: string;
  key: string;
  projectId: string;
  title: string;
  state: TaskState;
  /** Left out while the task has no card. */
  column?: BoardColumn;
  labels: string[];
  priority?: TaskPriority;
  dueAt?: string;
  closesAt?: string;
  completedAt?: string;
  assignee?: string;
  /** Left out for a task that is not in the plan. */
  slot?: PlanSlot;
  /** Its number in BIG 3. */
  position?: number;
  /** The day it came to its slot, as `2027-01-01`. */
  since: string;
  /** Only in BIG 3. */
  steps?: TaskStep[];
  /** Why the task waits for a person. */
  need?: "pull_request" | "answer";
  question?: string;
};

/** Whole days, the last one included. */
export type PlanSpan = { start: string; end: string };

export type PlanSettings = {
  /** Left out until it is set. */
  timeZone?: string;
  periodDays: number;
  periodEnd: string;
  /** The personal project. */
  project?: { id: string; key: string; title: string };
};

export type PersonalPlan = {
  settings: PlanSettings;
  today: string;
  period: PlanSpan;
  week: PlanSpan;
  followingWeek: PlanSpan;
  doneToday: number;
  doneInPeriod: number;
  big3: PlanTask[];
  freeBig3: number[];
  hiddenBig3: number[];
  big5: PlanTask[];
  thisWeek: PlanTask[];
  nextWeek: PlanTask[];
  leftOver: PlanTask[];
  later: PlanTask[];
  doing: PlanTask[];
  needsYou: PlanTask[];
  comingUp: PlanTask[];
  quick: PlanTask[];
};

/** One task with its text and the notes linked to it. */
export type PlanTaskPage = {
  task: PlanTask;
  idea: Idea;
  notes: PlanDocument[];
};

/** What was finished in one period. */
export type PlanPeriod = {
  period: PlanSpan;
  offset: number;
  done: number;
  days: { date: string; items: PlanTask[] }[];
  leftOver?: PlanTask[];
  hasEarlier: boolean;
};
