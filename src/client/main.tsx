import {
  Accordion,
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Card,
  Checkbox,
  createTheme,
  Divider,
  FileInput,
  Group,
  MantineProvider,
  Menu,
  Modal,
  MultiSelect,
  NativeSelect,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  TagsInput,
  Text,
  Textarea,
  TextInput,
  ThemeIcon,
  Title,
  useMantineColorScheme,
} from "@mantine/core";
import "@mantine/core/styles.css";
import { useMediaQuery } from "@mantine/hooks";
import {
  Archive,
  ArchiveRestore,
  ArrowRightLeft,
  Ban,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  ExternalLink,
  FolderKanban,
  Fullscreen,
  GitBranch,
  KeyRound,
  List,
  Lock,
  LogOut,
  MessageCircleQuestion,
  MessageSquareReply,
  Moon,
  Network,
  Pencil,
  PlugZap,
  Plus,
  RefreshCcw,
  Save,
  Send,
  Sun,
  Trash2,
  Upload,
  UserRound,
  Users as UsersIcon,
} from "lucide-react";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { buildWorkOrder, formatTaskKey } from "../shared/dependencies.js";
import {
  endpointOptions,
  integrationExamples,
  integrationExamplesForToken,
  oauthExamples,
} from "../shared/integrationExamples.js";
import {
  type ApiTokenProject,
  type ApiTokenSummary,
  type AuthMeResponse,
  type AuthRole,
  type BoardCard,
  type BoardColumn,
  type BoardColumns,
  boardColumns,
  type CreatedApiTokenResponse,
  type DocumentKind,
  documentKinds,
  type Idea,
  type IdeaStatus,
  type ImportProjectResult,
  ideaStatuses,
  type PermissionArea,
  type PersonalPlan,
  type PlanDocument,
  type PlanTask,
  type Project,
  type ProjectBundle,
  type ProjectWorkflow,
  type ReadinessEvent,
  type RemovedWorkersResponse,
  type Worker,
  type WorkerListResponse,
} from "../shared/types.js";
import {
  ArchiveDoneDialog,
  type ArchiveDoneTarget,
} from "./ArchiveDoneDialog.js";
import {
  ArchivedProjectsView,
  ArchiveProjectDialog,
} from "./ArchivedProjects.js";
import { ArchiveView } from "./ArchiveView.js";
import { api, isConflict, isNotFound } from "./api.js";
import { type ArchivedTaskRow, archivedTaskRows } from "./archiveUtils.js";
import vibepodIconUrl from "./assets/icon.png";
import {
  assigneeFilterOptions,
  filterColumnsByAssignee,
  resolveAssigneeFilter,
} from "./assigneeFilterUtils.js";
import { failedAttemptsLabel, formatClaimedSince } from "./automationUtils.js";
import {
  defaultBoardColumn,
  phoneBoardQuery,
  readBoardColumn,
  writeBoardColumn,
} from "./boardColumnPicker.js";
import {
  AnswerDialog,
  ApproveDialog,
  ReworkDialog,
} from "./ConversationDialogs.js";
import { CopyableCode } from "./CopyableCode.js";
import { DeleteTaskDialog, type DeleteTaskTarget } from "./DeleteTaskDialog.js";
import { formatDateTime } from "./dateTime.js";
import {
  GitHubIssueBadge,
  GitHubRepositoryBadge,
  GitHubSyncPanel,
} from "./GitHubIssue.js";
import { type GitHubStatus, issueLinkForIdea } from "./githubIssue.js";
import {
  navigationForProjectSelection,
  projectSelectorOptions,
  shouldShowProjectSidebar,
} from "./layoutNavigation.js";
import { createLoadOrder } from "./loadOrder.js";
import { InlineMarkdown, MarkdownText } from "./Markdown.js";
import {
  CriteriaPreview,
  MarkdownField,
  MarkdownPreview,
} from "./MarkdownField.js";
import type { MarkdownFieldMode } from "./markdownField.js";
import {
  formatNavigationPath,
  formatNavigationUrl,
  isPlanView,
  type NavigationState,
  type NavigationView,
  type PlanView,
  parseBoardSearch,
  parseNavigationPath,
  planViews,
} from "./navigation.js";
import { PasswordChangeForm } from "./PasswordChange.js";
import {
  PlanReadyDialog,
  type PlanReadyTarget,
  planReadyLimit,
} from "./PlanReadyDialog.js";
import {
  PullRequestBadge,
  PullRequestPanel,
  SuggestedPullRequest,
} from "./PullRequest.js";
import { PlanPages, planViewNames } from "./plan/PlanPages.js";
import { startView } from "./plan/planText.js";
import {
  downloadResponse,
  parseProjectBundleText,
  projectBundlePreview,
  projectExportFileName,
} from "./projectTransfer.js";
import {
  columnLabel,
  columnsOf,
  isSimpleProject,
  statusOptions,
} from "./projectWorkflow.js";
import { githubRepositoryLink } from "./repositoryUtils.js";
import { Sidebar } from "./Sidebar.js";
import { TaskDateBadges, TaskDateFields } from "./TaskDates.js";
import { TaskGraph } from "./TaskGraph.js";
import { TaskHistory } from "./TaskHistory.js";
import { TaskReviews } from "./TaskReviews.js";
import { TaskRuns } from "./TaskRuns.js";
import {
  TokenAccessFields,
  TokenPermissionsSummary,
} from "./TokenPermissions.js";
import {
  isCardReadinessStale,
  isReadinessStale,
  plannedManyNotice,
  plannedNotice,
  readinessColor,
  taskListCardView,
} from "./taskCardUtils.js";
import { dependencyLinks, dependencyOptions } from "./taskDependencyUtils.js";
import {
  emptyTaskDraft,
  type TaskDraft,
  taskDraftToIdeaPayload,
  taskToDraft,
} from "./taskDraftUtils.js";
import { formatTaskId } from "./taskIdentity.js";
import {
  filterAndSortTasks,
  filterColumnsBySearch,
  type TaskSortOption,
} from "./taskListUtils.js";
import { taskNavigationFor } from "./taskNavigation.js";
import { taskOverviewForIdea } from "./taskOverviewUtils.js";
import {
  accessDraftFor,
  accessPayload,
  emptyAccessDraft,
  type TokenAccessDraft,
} from "./tokenPermissions.js";
import { formatTokenProjectLabel } from "./tokenProjects.js";
import { UsersDialog } from "./Users.js";
import { WorkerActivity, WorkersIndicator } from "./Workers.js";
import {
  workerActivitySignature,
  workingWorkersByTask,
} from "./workerUtils.js";
import "./styles.css";

type AppState = {
  projects: Project[];
  ideas: Idea[];
  columns: BoardColumns;
  /** Cards archived from the Done column; they are not part of `columns`. */
  archivedCards: BoardCard[];
  documents: PlanDocument[];
};

type ActiveView = NavigationView;

/** How the task list renders: flat cards, or the dependency graph. */
type TaskViewMode = "list" | "tree";

type AuthState =
  | { status: "checking" }
  | {
      status: "authenticated";
      username: string;
      role: AuthRole;
      /** A user with a temporary password sees only the password form. */
      mustChangePassword: boolean;
    }
  | { status: "unauthenticated" };

type SignedIn = Extract<AuthState, { status: "authenticated" }>;

const signedIn = (me: AuthMeResponse, fallbackName: string): SignedIn => ({
  status: "authenticated",
  username: me.username ?? fallbackName,
  // A server from before users existed sends no role: it knows only the admin.
  role: me.role ?? "admin",
  mustChangePassword: me.mustChangePassword ?? false,
});

type LoginDraft = {
  username: string;
  password: string;
};

type ProjectDraft = {
  id?: string;
  key: string;
  title: string;
  summary: string;
  workflow: ProjectWorkflow;
  requiredApprovals: number;
  maxReviewRounds: number;
};

type NoteDraft = {
  id?: string;
  title: string;
  kind: DocumentKind;
  content: string;
  linkedIdeaId: string;
};

type TaskModalState = {
  mode: "create" | "edit";
  draft: TaskDraft;
  originalDraft: TaskDraft | null;
  isFullscreen: boolean;
};

type TaskViewModalState = {
  ideaId: string;
  card: BoardCard;
};

type ReadinessModalState = {
  ideaId: string;
  ideaTitle: string;
};

type NoteModalState = {
  mode: "create" | "edit";
  draft: NoteDraft;
};

type ProjectModalState = {
  mode: "create" | "edit";
  draft: ProjectDraft;
};

type ProjectImportState = {
  bundle: ProjectBundle | null;
  error: string;
  isSubmitting: boolean;
};

type CreatedTokenState = {
  name: string;
  token: string;
  projects: ApiTokenProject[];
} | null;

/** A new token while its form is filled in. */
type TokenDraft = {
  name: string;
  access: TokenAccessDraft;
};

/** The projects and permissions being edited for an existing token. */
type TokenAccessEdit = {
  tokenId: string;
  access: TokenAccessDraft;
} | null;

const emptyColumns: BoardColumns = {
  ready: [],
  planned: [],
  in_progress: [],
  review: [],
  pr_ready: [],
  done: [],
};

const emptyProjectDraft = (): ProjectDraft => ({
  key: "",
  title: "",
  summary: "",
  workflow: "agents",
  requiredApprovals: 1,
  maxReviewRounds: 3,
});

/** How often the workers of the open project are polled while the page is visible. */
const workerPollMs = 5000;
// While a worker is online the board also reloads this often: a claim and a
// hand-over can both happen between two worker polls and leave no trace in them.
const activeBoardRefreshMs = 30_000;

/** Matches the import body limit of the server, so oversized files fail early. */
const maxProjectBundleBytes = 10 * 1024 * 1024;

const emptyProjectImportState = (): ProjectImportState => ({
  bundle: null,
  error: "",
  isSubmitting: false,
});

const emptyNoteDraft = (): NoteDraft => ({
  title: "",
  kind: "notes",
  content: "",
  linkedIdeaId: "",
});

const emptyLoginDraft = (): LoginDraft => ({
  username: "",
  password: "",
});

const emptyTokenDraft = (): TokenDraft => ({
  name: "",
  access: emptyAccessDraft(),
});

const initialNavigation = parseNavigationPath(window.location.pathname);
const initialBoardSearch =
  initialNavigation.activeView === "board"
    ? parseBoardSearch(window.location.search)
    : "";

const appTheme = createTheme({
  primaryColor: "teal",
  defaultRadius: "md",
  black: "#1f2937",
  white: "#ffffff",
  fontFamily:
    'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  headings: {
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontWeight: "700",
  },
  colors: {
    teal: [
      "#e7f8f4",
      "#c8eee5",
      "#9adfd1",
      "#69cfbc",
      "#43bba8",
      "#2f9e8f",
      "#247f73",
      "#1d665d",
      "#194f49",
      "#113b36",
    ],
    slate: [
      "#f8fafc",
      "#f1f5f9",
      "#e2e8f0",
      "#cbd5e1",
      "#94a3b8",
      "#64748b",
      "#475569",
      "#334155",
      "#1f2937",
      "#0f172a",
    ],
  },
});

const App = () => {
  const { colorScheme, toggleColorScheme } = useMantineColorScheme();
  const [auth, setAuth] = useState<AuthState>({ status: "checking" });
  const [loginDraft, setLoginDraft] = useState<LoginDraft>(emptyLoginDraft());
  const [state, setState] = useState<AppState>({
    projects: [],
    ideas: [],
    columns: emptyColumns,
    archivedCards: [],
    documents: [],
  });
  const [activeView, setActiveView] = useState<ActiveView>(
    initialNavigation.activeView,
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    initialNavigation.selectedProjectId,
  );
  // The task that is open on a page of its own in the plan.
  const [planTaskKey, setPlanTaskKey] = useState(
    initialNavigation.taskKey ?? "",
  );
  // Without an address of its own, the board opens where its user left off planning.
  const [isChoosingStart, setIsChoosingStart] = useState(
    () => window.location.pathname === "/",
  );
  const [projectModal, setProjectModal] = useState<ProjectModalState | null>(
    null,
  );
  // Archived projects stay out of `state.projects`; they are listed on their own.
  const [archivedProjects, setArchivedProjects] = useState<Project[]>([]);
  // Whether the list was read at least once, and whether its last read failed:
  // an unread list is neither empty nor missing a project.
  const [archivedProjectsLoaded, setArchivedProjectsLoaded] = useState(false);
  const [archivedProjectsFailed, setArchivedProjectsFailed] = useState(false);
  const [archiveProjectTarget, setArchiveProjectTarget] =
    useState<Project | null>(null);
  const [projectImport, setProjectImport] = useState<ProjectImportState | null>(
    null,
  );
  const [taskModal, setTaskModal] = useState<TaskModalState | null>(null);
  const [descriptionMode, setDescriptionMode] =
    useState<MarkdownFieldMode>("edit");
  const [criteriaMode, setCriteriaMode] = useState<MarkdownFieldMode>("edit");
  // Notes start collapsed; ids of the notes the user has expanded.
  const [openNoteIds, setOpenNoteIds] = useState<string[]>([]);
  const [taskViewModal, setTaskViewModal] = useState<TaskViewModalState | null>(
    null,
  );
  const [readinessModal, setReadinessModal] =
    useState<ReadinessModalState | null>(null);
  const [readinessEvents, setReadinessEvents] = useState<
    ReadinessEvent[] | null
  >(null);
  const [readinessError, setReadinessError] = useState("");
  const [noteModal, setNoteModal] = useState<NoteModalState | null>(null);
  const [taskViewMode, setTaskViewMode] = useState<TaskViewMode>("list");
  const [taskSort, setTaskSort] = useState<TaskSortOption>("created_desc");
  const [taskStatusFilter, setTaskStatusFilter] = useState<IdeaStatus | "">("");
  const [taskLabelFilter, setTaskLabelFilter] = useState("");
  // One holder lens for both views: picking a holder on the board and switching
  // to the task list keeps answering the same question, "what is theirs?".
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [taskSearch, setTaskSearch] = useState("");
  const [boardSearch, setBoardSearch] = useState(initialBoardSearch);
  const [draggingCardId, setDraggingCardId] = useState("");
  const [dragOverColumn, setDragOverColumn] = useState<BoardColumn | null>(
    null,
  );
  const [error, setError] = useState<string>("");
  const [notice, setNotice] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);
  const [isMcpGuideOpen, setIsMcpGuideOpen] = useState(false);
  const [isTokenManagerOpen, setIsTokenManagerOpen] = useState(false);
  const [isPasswordDialogOpen, setIsPasswordDialogOpen] = useState(false);
  const [isUsersOpen, setIsUsersOpen] = useState(false);
  const [tokens, setTokens] = useState<ApiTokenSummary[]>([]);
  const [githubStatus, setGitHubStatus] = useState<GitHubStatus | null>(null);
  // The dialog replaces the modal it was opened from; `restore` brings that back on cancel.
  const [deleteTarget, setDeleteTarget] = useState<
    (DeleteTaskTarget & { restore: () => void }) | null
  >(null);
  const [archiveDoneTarget, setArchiveDoneTarget] =
    useState<ArchiveDoneTarget | null>(null);
  const [planReadyTarget, setPlanReadyTarget] =
    useState<PlanReadyTarget | null>(null);
  // Cards whose Plan request is in flight. The ref refuses a second click that
  // comes before the re-render disables the button.
  const [planningCardIds, setPlanningCardIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const planningCardIdsRef = useRef(new Set<string>());
  const [createdToken, setCreatedToken] = useState<CreatedTokenState>(null);
  const [tokenDraft, setTokenDraft] = useState<TokenDraft>(emptyTokenDraft());
  const [permissionAreas, setPermissionAreas] = useState<PermissionArea[]>([]);
  const [tokenAccessEdit, setTokenAccessEdit] = useState<TokenAccessEdit>(null);
  const [workers, setWorkers] = useState<Worker[]>([]);
  // The card whose question is being answered, and the reviewed card being sent back.
  const [answerTarget, setAnswerTarget] = useState<BoardCard | null>(null);
  const [approveTarget, setApproveTarget] = useState<BoardCard | null>(null);
  const [reworkTarget, setReworkTarget] = useState<BoardCard | null>(null);
  const [automation, setAutomation] = useState<
    WorkerListResponse["automation"] | null
  >(null);
  // Bumped after a control is used, so the worker list refreshes at once.
  const [workersVersion, setWorkersVersion] = useState(0);
  // The project the shown workers belong to.
  const workersProjectRef = useRef<string | null>(null);
  // Counts board loads, so panels loaded on their own (run reports) reload with the board.
  const [loadCount, setLoadCount] = useState(0);

  // Loads overlap (a worker poll reloads while a move reloads too): an older
  // snapshot never replaces a newer one, but a newer load that fails does not
  // throw away an older one that succeeded.
  const loadOrder = useRef(createLoadOrder()).current;

  /**
   * A background reload keeps the error banner: the user has not read it yet.
   * Returns the loaded tasks, even when a newer load already replaced them.
   */
  const loadState = async ({ background = false } = {}): Promise<Idea[]> => {
    const ticket = loadOrder.start();
    if (!background) setError("");
    const [projects, ideas, board, archived, documents, github, retired] =
      await Promise.all([
        api<{ items: Project[] }>("/api/projects"),
        api<{ items: Idea[] }>("/api/ideas"),
        api<{ columns: BoardColumns }>("/api/board"),
        // The board stays usable when the archive cannot be read; the
        // previously loaded archived cards are kept so they stay hidden.
        api<{ items: BoardCard[] }>("/api/board/archived").catch(() => null),
        api<{ items: PlanDocument[] }>("/api/documents"),
        // Sync buttons stay disabled when the status cannot be read.
        api<GitHubStatus>("/api/github").catch(() => null),
        // Archived projects keep the last list when it cannot be read.
        api<{ items: Project[] }>("/api/projects?archived=true").catch(
          () => null,
        ),
      ]);
    if (!loadOrder.apply(ticket)) return ideas.items;
    setGitHubStatus(github);
    if (retired) {
      // The users dialog lists these on every render: an answer without a list
      // must not become the state.
      setArchivedProjects(retired.items ?? []);
      setArchivedProjectsLoaded(true);
    }
    setArchivedProjectsFailed(!retired);
    setState((prev) => ({
      projects: projects.items,
      ideas: ideas.items,
      columns: board.columns,
      archivedCards: archived ? archived.items : prev.archivedCards,
      documents: documents.items,
    }));
    if (!archived) setError("Failed to load archived cards");
    setLoadCount((count) => count + 1);
    setIsLoading(false);
    return ideas.items;
  };

  // The worker poll outlives renders; it reloads through the latest loadState.
  const loadStateRef = useRef(loadState);
  loadStateRef.current = loadState;

  const loginAdmin = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      const me = await api<AuthMeResponse>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify(loginDraft),
      });
      const next = signedIn(me, loginDraft.username);
      setAuth(next);
      setLoginDraft(emptyLoginDraft());
      // The board answers 403 until the temporary password is replaced.
      if (next.mustChangePassword) return;
      setIsLoading(true);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in");
    }
  };

  const markPasswordSet = () => {
    setAuth((current) =>
      current.status === "authenticated"
        ? { ...current, mustChangePassword: false }
        : current,
    );
  };

  // The temporary password is replaced: the board can be loaded now.
  const finishFirstPassword = async () => {
    markPasswordSet();
    setIsLoading(true);
    try {
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load board");
      setIsLoading(false);
    }
  };

  const finishPasswordChange = () => {
    markPasswordSet();
    setIsPasswordDialogOpen(false);
    setError("");
    setNotice("Password changed.");
  };

  const logoutAdmin = async () => {
    await api<AuthMeResponse>("/api/auth/logout", { method: "POST" }).catch(
      () => undefined,
    );
    setAuth({ status: "unauthenticated" });
    setState({
      projects: [],
      ideas: [],
      columns: emptyColumns,
      archivedCards: [],
      documents: [],
    });
    setSelectedProjectId("");
    setActiveView("projects");
    setPlanTaskKey("");
    setBoardSearch("");
    setIsTokenManagerOpen(false);
  };

  const syncGitHubIssue = async (ideaId: string, action: "push" | "pull") => {
    await api<{ item: Idea }>(`/api/ideas/${ideaId}/github/${action}`, {
      method: "POST",
    });
    await loadState();
  };

  const loadTokens = async () => {
    const response = await api<{ items: ApiTokenSummary[] }>("/api/tokens");
    setTokens(response.items);
  };

  const loadPermissionAreas = async () => {
    const response = await api<{ items: PermissionArea[] }>(
      "/api/permission-areas",
    );
    setPermissionAreas(response.items);
  };

  const openTokenManager = async () => {
    setError("");
    setCreatedToken(null);
    setTokenDraft(emptyTokenDraft());
    setTokenAccessEdit(null);
    setIsTokenManagerOpen(true);
    try {
      await Promise.all([loadTokens(), loadPermissionAreas()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tokens");
    }
  };

  const createToken = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      const created = await api<CreatedApiTokenResponse>("/api/tokens", {
        method: "POST",
        body: JSON.stringify({
          name: tokenDraft.name,
          ...accessPayload(permissionAreas, tokenDraft.access),
        }),
      });
      setCreatedToken({
        name: created.item.name,
        token: created.token,
        projects: created.item.projects,
      });
      setTokenDraft(emptyTokenDraft());
      await loadTokens();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create token");
    }
  };

  const revokeToken = async (tokenId: string) => {
    setError("");
    await api(`/api/tokens/${tokenId}/revoke`, { method: "POST" });
    await loadTokens();
  };

  const saveTokenAccess = async () => {
    const saved = tokenAccessEdit;
    if (!saved) {
      return;
    }
    setError("");
    try {
      await api(`/api/tokens/${saved.tokenId}`, {
        method: "PATCH",
        body: JSON.stringify(accessPayload(permissionAreas, saved.access)),
      });
      // Close the editor only if it still shows what was saved: the admin may have
      // opened another token, or changed this one further, while the save was under way.
      setTokenAccessEdit((current) => (current === saved ? null : current));
      await loadTokens();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to change the token",
      );
    }
  };

  // The task modal handlers are recreated on every render and are declared far
  // below, after the derived task lists they read. Keeping the latest ones in a
  // ref lets the key listeners stay subscribed to `taskModal` alone while still
  // seeing the current filters and draft.
  const taskModalHandlersRef = useRef({
    save: (_event: FormEvent) => {},
    navigate: (_direction: number) => {},
    close: () => {},
  });

  // Keyboard shortcuts for task modal
  useEffect(() => {
    if (!taskModal) {
      return;
    }

    const handleTaskModalKeydown = (event: KeyboardEvent) => {
      // Ctrl+S to save. Escape is left to the shared close handler below, which
      // applies the unsaved-changes guard.
      if ((event.ctrlKey || event.metaKey) && event.key === "s") {
        event.preventDefault();
        taskModalHandlersRef.current.save(event as unknown as FormEvent);
        return;
      }

      // Arrow keys to navigate tasks (only when not in an input)
      const activeElement = document.activeElement;
      const isInInput =
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLTextAreaElement ||
        activeElement instanceof HTMLSelectElement ||
        activeElement?.getAttribute("contenteditable") === "true";

      if (!isInInput) {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          const direction = event.key === "ArrowLeft" ? -1 : 1;
          taskModalHandlersRef.current.navigate(direction);
        }
      }
    };

    window.addEventListener("keydown", handleTaskModalKeydown);
    return () => window.removeEventListener("keydown", handleTaskModalKeydown);
  }, [taskModal]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: bootstrap must run once on mount only
  useEffect(() => {
    const bootstrap = async () => {
      try {
        const me = await api<AuthMeResponse>("/api/auth/me");
        if (!me.authenticated) {
          setAuth({ status: "unauthenticated" });
          setIsLoading(false);
          return;
        }
        const next = signedIn(me, "admin");
        setAuth(next);
        if (next.mustChangePassword) {
          setIsLoading(false);
          return;
        }
        await loadState();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load board");
        setAuth({ status: "unauthenticated" });
        setIsLoading(false);
      }
    };

    void bootstrap();
  }, []);

  useEffect(() => {
    const normalizedUrl = formatNavigationUrl(
      initialNavigation,
      initialBoardSearch,
    );
    if (window.location.pathname !== "/" && currentUrl() !== normalizedUrl) {
      window.history.replaceState(window.history.state, "", normalizedUrl);
    }

    const updateNavigationFromUrl = () => {
      const nextNavigation = parseNavigationPath(window.location.pathname);
      setActiveView(nextNavigation.activeView);
      setSelectedProjectId(nextNavigation.selectedProjectId);
      setPlanTaskKey(nextNavigation.taskKey ?? "");
      setBoardSearch(
        nextNavigation.activeView === "board"
          ? parseBoardSearch(window.location.search)
          : "",
      );
    };

    window.addEventListener("popstate", updateNavigationFromUrl);
    return () =>
      window.removeEventListener("popstate", updateNavigationFromUrl);
  }, []);

  const isSignedIn =
    auth.status === "authenticated" && !auth.mustChangePassword;
  useEffect(() => {
    if (!isChoosingStart || !isSignedIn) return;
    let cancelled = false;
    void api<PersonalPlan>("/api/plan")
      .then(startView)
      .catch(() => "projects" as const)
      .then((view) => {
        if (cancelled) return;
        const start = { activeView: view, selectedProjectId: "" };
        window.history.replaceState(null, "", formatNavigationPath(start));
        setActiveView(view);
        setIsChoosingStart(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isChoosingStart, isSignedIn]);

  // The plan changes tasks without loading the board. It is loaded once somebody looks at it.
  const isBoardStale = useRef(false);
  const showsPlan = isPlanView(activeView);
  useEffect(() => {
    if (showsPlan || !isBoardStale.current) return;
    isBoardStale.current = false;
    void loadStateRef.current({ background: true }).catch(() => undefined);
  }, [showsPlan]);

  useEffect(() => {
    if (!readinessModal) {
      setReadinessEvents(null);
      setReadinessError("");
      return;
    }
    let cancelled = false;
    api<{ items: ReadinessEvent[] }>(
      `/api/ideas/${readinessModal.ideaId}/readiness`,
    )
      .then((response) => {
        if (!cancelled) setReadinessEvents(response.items);
      })
      .catch((requestError: Error) => {
        if (!cancelled) setReadinessError(requestError.message);
      });
    return () => {
      cancelled = true;
    };
  }, [readinessModal]);

  // Workers of the open project: their status, and the live indicator on the
  // cards they work on. When what they do changes, automation moved cards, so
  // the board reloads too, and it reloads regularly while any worker is online.
  // Only whether the view has workers to watch: the poll must not start over
  // with every switch between the views of a project.
  const isArchivedView = activeView === "archivedProjects";
  // biome-ignore lint/correctness/useExhaustiveDependencies: workersVersion asks for an immediate refresh
  useEffect(() => {
    // Another project's workers must not show while this one's load; a refresh
    // of the same project (workersVersion) keeps the list it shows.
    if (workersProjectRef.current !== selectedProjectId) {
      workersProjectRef.current = selectedProjectId;
      setWorkers([]);
      setAutomation(null);
    }
    // An archived project opened read-only has no workers to watch.
    if (
      auth.status !== "authenticated" ||
      !selectedProjectId ||
      isArchivedView
    ) {
      setWorkers([]);
      setAutomation(null);
      return;
    }
    let cancelled = false;
    let signature: string | null = null;
    let lastReload = Date.now();
    const reload = () => {
      lastReload = Date.now();
      void loadStateRef.current({ background: true }).catch(() => undefined);
    };
    const poll = async () => {
      try {
        const response = await api<WorkerListResponse>(
          `/api/workers?projectId=${encodeURIComponent(selectedProjectId)}`,
        );
        if (cancelled) return;
        setWorkers(response.items);
        setAutomation(response.automation ?? null);
        const next = workerActivitySignature(response.items);
        const active = response.items.some(
          (worker) => worker.status !== "offline",
        );
        if (signature !== null && next !== signature) {
          reload();
        } else if (active && Date.now() - lastReload >= activeBoardRefreshMs) {
          reload();
        }
        signature = next;
      } catch {
        if (!cancelled) {
          setWorkers([]);
          setAutomation(null);
        }
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void poll();
    }, workerPollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [auth.status, selectedProjectId, workersVersion, isArchivedView]);

  useEffect(() => {
    if (
      !isMcpGuideOpen &&
      !isTokenManagerOpen &&
      !projectModal &&
      !projectImport &&
      !taskModal &&
      !taskViewModal &&
      !noteModal &&
      !readinessModal
    ) {
      return;
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      setIsMcpGuideOpen(false);
      setIsTokenManagerOpen(false);
      setProjectModal(null);
      // An import in flight owns the dialog until the request settles, the same
      // rule the modal's own onClose and closeOnClickOutside guards apply.
      setProjectImport((current) => (current?.isSubmitting ? current : null));
      // Routed through closeTaskModal so the unsaved-changes guard applies.
      taskModalHandlersRef.current.close();
      setTaskViewModal(null);
      setNoteModal(null);
      setReadinessModal(null);
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [
    isMcpGuideOpen,
    isTokenManagerOpen,
    projectModal,
    projectImport,
    taskModal,
    taskViewModal,
    noteModal,
    readinessModal,
  ]);

  const selectedProject = state.projects.find(
    (project) => project.id === selectedProjectId,
  );
  const importPreview = projectImport?.bundle
    ? projectBundlePreview(projectImport.bundle, [
        ...state.projects,
        ...archivedProjects,
      ])
    : null;
  const replacesProject =
    Boolean(importPreview?.existingProjectId) &&
    !importPreview?.existingProjectArchived;
  const projectIdeas = useMemo(
    () =>
      selectedProject
        ? state.ideas.filter((idea) => idea.projectId === selectedProject.id)
        : [],
    [state.ideas, selectedProject],
  );
  const projectColumns = useMemo(
    () =>
      selectedProject
        ? filterColumnsByProject(state.columns, selectedProject.id)
        : emptyColumns,
    [state.columns, selectedProject],
  );
  const assigneeOptions = useMemo(
    () =>
      assigneeFilterOptions(
        projectIdeas,
        boardColumns.flatMap((column) => projectColumns[column] ?? []),
      ),
    [projectIdeas, projectColumns],
  );
  const activeAssigneeFilter = resolveAssigneeFilter(
    assigneeFilter,
    assigneeOptions,
  );
  const visibleProjectColumns = useMemo(() => {
    const searched =
      selectedProject && boardSearch.trim()
        ? filterColumnsBySearch(
            projectColumns,
            boardSearch,
            selectedProject.key,
            new Map(state.ideas.map((idea) => [idea.id, idea])),
          )
        : projectColumns;
    return activeAssigneeFilter
      ? filterColumnsByAssignee(searched, activeAssigneeFilter)
      : searched;
  }, [
    projectColumns,
    boardSearch,
    selectedProject,
    state.ideas,
    activeAssigneeFilter,
  ]);
  const isBoardFiltered = visibleProjectColumns !== projectColumns;
  // Phones show one column at a time, picked from a dropdown and remembered per project.
  const isPhoneBoard = useMediaQuery(phoneBoardQuery, false, {
    getInitialValueInEffect: false,
  });
  const [pickedBoardColumns, setPickedBoardColumns] = useState<
    Record<string, BoardColumn>
  >({});
  const projectBoardColumns = columnsOf(selectedProject);
  const pickedBoardColumn = selectedProject
    ? (pickedBoardColumns[selectedProject.id] ??
      readBoardColumn(selectedProject.id))
    : null;
  // A column picked before the project became a simple one may be gone.
  const shownBoardColumn: BoardColumn | null = !selectedProject
    ? null
    : pickedBoardColumn && projectBoardColumns.includes(pickedBoardColumn)
      ? pickedBoardColumn
      : defaultBoardColumn(projectColumns);
  // The default is settled once the board has loaded, so a card moving out of the
  // shown column (by hand or by a worker) does not switch the column under the user.
  useEffect(() => {
    if (!selectedProject || loadCount === 0) return;
    const projectId = selectedProject.id;
    setPickedBoardColumns((current) =>
      current[projectId]
        ? current
        : {
            ...current,
            [projectId]:
              readBoardColumn(projectId) ?? defaultBoardColumn(projectColumns),
          },
    );
  }, [selectedProject, loadCount, projectColumns]);
  const pickBoardColumn = (column: BoardColumn) => {
    if (!selectedProject) return;
    writeBoardColumn(selectedProject.id, column);
    setPickedBoardColumns((current) => ({
      ...current,
      [selectedProject.id]: column,
    }));
  };
  const shownColumns = isPhoneBoard
    ? projectBoardColumns.filter((column) => column === shownBoardColumn)
    : projectBoardColumns;
  const workerByTask = useMemo(() => workingWorkersByTask(workers), [workers]);
  const projectDocuments = selectedProject
    ? state.documents.filter(
        (document) => document.projectId === selectedProject.id,
      )
    : [];
  const taskViewIdea = taskViewModal
    ? (state.ideas.find((idea) => idea.id === taskViewModal.ideaId) ?? null)
    : null;
  const taskViewProject = taskViewIdea
    ? (state.projects.find(
        (project) => project.id === taskViewIdea.projectId,
      ) ?? null)
    : null;
  // The modal keeps the card it was opened from only as a fallback: a sync or edit while it
  // is open reloads the board, and the view must show that fresh card.
  const taskViewCard = taskViewModal
    ? ([
        ...boardColumns.flatMap((column) => state.columns[column] ?? []),
        ...state.archivedCards,
      ].find((card) => card.id === taskViewModal.card.id) ?? taskViewModal.card)
    : null;
  // Board cards only link to GitHub; the task view is where the path and remote show.
  // A card keeps its own repository fields (they can be set, or cleared, on the card
  // alone), so they win; the task's apply to a task that has no card.
  const taskViewRepositoryPath = taskViewCard
    ? taskViewCard.repositoryLocalPath
    : taskViewIdea?.repositoryLocalPath;
  const taskViewRepositoryRemote = taskViewCard
    ? taskViewCard.repositoryRemoteUrl
    : taskViewIdea?.repositoryRemoteUrl;
  const taskViewRepositoryLink = githubRepositoryLink(taskViewRepositoryRemote);
  // An archived task opens read-only; Unarchive is the way back to the board.
  const isTaskViewArchived = Boolean(taskViewCard?.archivedAt);
  const ideaById = new Map(state.ideas.map((idea) => [idea.id, idea]));
  const taskOverview =
    taskViewIdea && taskViewProject
      ? taskOverviewForIdea(taskViewIdea, taskViewProject.key)
      : null;
  const taskLabelOptions = Array.from(
    new Set(projectIdeas.flatMap((idea) => idea.labels)),
  ).sort((a, b) => a.localeCompare(b));
  const taskModalLabelOptions = Array.from(
    new Set([...taskLabelOptions, ...(taskModal?.draft.labels ?? [])]),
  ).sort((a, b) => a.localeCompare(b));
  const projectArchivedCards = useMemo(
    () =>
      selectedProject
        ? state.archivedCards.filter(
            (card) => card.projectId === selectedProject.id,
          )
        : [],
    [state.archivedCards, selectedProject],
  );
  const archivedIdeaIds = useMemo(
    () =>
      new Set(
        projectArchivedCards.flatMap((card) =>
          card.ideaId ? [card.ideaId] : [],
        ),
      ),
    [projectArchivedCards],
  );
  // The graph derivations below traverse the dependency graph, so they are
  // memoized: the task modal re-renders on every keystroke. Archived cards are
  // included: an archived task is still done for the tasks that depend on it.
  const projectCards = useMemo(
    () => [
      ...boardColumns.flatMap((column) => projectColumns[column] ?? []),
      ...projectArchivedCards,
    ],
    [projectColumns, projectArchivedCards],
  );
  const projectCardColumns = useMemo(
    () =>
      new Map(
        projectCards
          .filter((card): card is BoardCard & { ideaId: string } =>
            Boolean(card.ideaId),
          )
          .map((card) => [card.ideaId, card.column]),
      ),
    [projectCards],
  );
  const projectWorkOrder = useMemo(
    () =>
      selectedProject
        ? buildWorkOrder(
            projectIdeas,
            projectCards,
            new Map([[selectedProject.id, selectedProject.key]]),
          )
        : { items: [], cyclicTaskIds: [] },
    [projectIdeas, projectCards, selectedProject],
  );
  const workOrderPositions = useMemo(
    () =>
      new Map(projectWorkOrder.items.map((item) => [item.id, item.position])),
    [projectWorkOrder],
  );
  const taskDependencyOptions = useMemo(
    () =>
      selectedProject
        ? dependencyOptions(
            projectIdeas,
            selectedProject.key,
            taskModal?.draft.id,
          )
        : [],
    [projectIdeas, selectedProject, taskModal?.draft.id],
  );
  const taskViewBlockedBy =
    taskViewIdea && taskViewProject
      ? dependencyLinks(
          taskViewIdea.dependsOn,
          ideaById,
          taskViewProject.key,
          taskViewIdea.blockedBy,
        )
      : [];
  const taskViewBlocks =
    taskViewIdea && taskViewProject
      ? dependencyLinks(taskViewIdea.blocks, ideaById, taskViewProject.key)
      : [];
  // Archived tasks leave the task list; they are only reachable from the Archive
  // view. Work order and dependency lookups above still use every task.
  const listedProjectIdeas = useMemo(
    () => projectIdeas.filter((idea) => !archivedIdeaIds.has(idea.id)),
    [projectIdeas, archivedIdeaIds],
  );
  const visibleProjectIdeas = useMemo(
    () =>
      filterAndSortTasks(listedProjectIdeas, {
        sort: taskSort,
        status: taskStatusFilter,
        label: taskLabelFilter,
        assignee: activeAssigneeFilter,
        search: taskSearch,
        projectKey: selectedProject?.key,
        workOrder: workOrderPositions,
      }),
    [
      listedProjectIdeas,
      taskSort,
      taskStatusFilter,
      taskLabelFilter,
      activeAssigneeFilter,
      taskSearch,
      selectedProject?.key,
      workOrderPositions,
    ],
  );
  // Navigation follows the list the user actually sees, so the counter matches
  // the filtered total and the arrows never jump to a hidden task.
  const taskModalNavigation = taskNavigationFor(
    visibleProjectIdeas,
    taskModal?.mode === "edit" ? taskModal.draft.id : undefined,
  );
  const navigateToAdjacentTask = (direction: number) => {
    if (!taskModalNavigation || taskModalNavigation.total < 2) {
      return;
    }
    openEditTask(
      direction < 0 ? taskModalNavigation.previous : taskModalNavigation.next,
    );
  };
  const archivedRows = selectedProject
    ? archivedTaskRows(projectArchivedCards, ideaById, selectedProject.key)
    : [];
  const showProjectSidebar = shouldShowProjectSidebar(
    activeView,
    !!selectedProject,
  );
  const projectOptions = projectSelectorOptions(state.projects);
  const isDarkTheme = colorScheme === "dark";

  if (auth.status === "checking" || (isSignedIn && isChoosingStart)) {
    return (
      <main className="login-shell">
        <Paper className="login-panel" withBorder radius="md" p="lg">
          <Alert color="blue" variant="light">
            Loading board...
          </Alert>
        </Paper>
      </main>
    );
  }

  if (auth.status === "unauthenticated") {
    return (
      <main className="login-shell">
        <Paper className="login-panel" withBorder radius="md" p="xl">
          <form
            className="modal-form"
            onSubmit={(event) => void loginAdmin(event)}
          >
            <Stack gap="md">
              <Group gap="sm">
                <ThemeIcon variant="light" color="teal" size={42} radius="md">
                  <KeyRound size={22} />
                </ThemeIcon>
                <Box>
                  <Title order={2}>Sign in</Title>
                  <Text c="dimmed">vibepod-board</Text>
                </Box>
              </Group>
              {error && (
                <Alert color="red" variant="light">
                  {error}
                </Alert>
              )}
              <TextInput
                label="Username"
                aria-label="Username"
                value={loginDraft.username}
                onChange={(event) =>
                  setLoginDraft((current) => ({
                    ...current,
                    username: event.target.value,
                  }))
                }
                required
              />
              <TextInput
                label="Password"
                aria-label="Password"
                type="password"
                value={loginDraft.password}
                onChange={(event) =>
                  setLoginDraft((current) => ({
                    ...current,
                    password: event.target.value,
                  }))
                }
                required
              />
              <Button type="submit" leftSection={<KeyRound size={16} />}>
                Sign In
              </Button>
            </Stack>
          </form>
        </Paper>
      </main>
    );
  }

  if (auth.mustChangePassword) {
    return (
      <main className="login-shell">
        <Paper className="login-panel" withBorder radius="md" p="xl">
          <Stack gap="md">
            <Group gap="sm">
              <ThemeIcon variant="light" color="teal" size={42} radius="md">
                <KeyRound size={22} />
              </ThemeIcon>
              <Box>
                <Title order={2}>Set a new password</Title>
                <Text c="dimmed">Signed in as {auth.username}</Text>
              </Box>
            </Group>
            <Text size="sm">
              Your password is temporary. Choose your own to continue.
            </Text>
            <PasswordChangeForm onChanged={() => void finishFirstPassword()} />
            <Button
              type="button"
              variant="subtle"
              color="gray"
              leftSection={<LogOut size={16} />}
              onClick={() => void logoutAdmin()}
            >
              Sign Out
            </Button>
          </Stack>
        </Paper>
      </main>
    );
  }

  // Creating, changing and removing projects and users is the admin's. A user works in
  // the assigned projects and manages their own API tokens.
  const isAdmin = auth.role === "admin";

  /** `from` is the page of the plan a task is opened from, where one step back leads. */
  const navigateTo = (
    navigation: NavigationState,
    { replace = false, from }: { replace?: boolean; from?: PlanView } = {},
  ) => {
    // Navigating always lands on an unfiltered view.
    const url = formatNavigationUrl(navigation);
    const entry = from ? { from } : null;
    if (replace) {
      window.history.replaceState(entry, "", url);
    } else if (currentUrl() !== url) {
      window.history.pushState(entry, "", url);
    }
    setSelectedProjectId(navigation.selectedProjectId);
    setActiveView(navigation.activeView);
    setPlanTaskKey(navigation.taskKey ?? "");
    setBoardSearch("");
  };

  const openPlanView = (view: PlanView) =>
    navigateTo({ activeView: view, selectedProjectId: "" });

  /** Opens the same dialog as in the project, on top of the plan. */
  const editPlannedTask = async (task: PlanTask) => {
    setSelectedProjectId(task.projectId);
    try {
      const idea = (await loadState()).find((item) => item.id === task.id);
      if (idea) openEditTask(idea);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load task");
    }
  };

  const changeBoardSearch = (search: string) => {
    setBoardSearch(search);
    // Typing refines the current page rather than adding history entries.
    window.history.replaceState(
      null,
      "",
      formatNavigationUrl({ activeView: "board", selectedProjectId }, search),
    );
  };

  const selectProject = (projectId: string | null) => {
    if (!projectId) {
      return;
    }
    navigateTo(navigationForProjectSelection(activeView, projectId));
  };

  const openProject = (
    project: Project,
    view: Exclude<ActiveView, "projects"> = "ideas",
  ) => {
    navigateTo({ activeView: view, selectedProjectId: project.id });
  };

  const returnToProjects = () => {
    navigateTo({ activeView: "projects", selectedProjectId: "" });
  };

  const openCreateProject = () => {
    setProjectModal({ mode: "create", draft: emptyProjectDraft() });
  };

  const openEditProject = (project: Project) => {
    setProjectModal({
      mode: "edit",
      draft: {
        id: project.id,
        key: project.key,
        title: project.title,
        summary: project.summary,
        workflow: project.workflow ?? "agents",
        requiredApprovals: project.requiredApprovals ?? 1,
        maxReviewRounds: project.maxReviewRounds ?? 3,
      },
    });
  };

  const updateProjectDraft = (patch: Partial<ProjectDraft>) => {
    setProjectModal((current) =>
      current ? { ...current, draft: { ...current.draft, ...patch } } : current,
    );
  };

  const saveProject = async (event: FormEvent) => {
    event.preventDefault();
    if (!projectModal) {
      return;
    }
    setError("");
    const payload = {
      key: projectModal.draft.key,
      title: projectModal.draft.title,
      summary: projectModal.draft.summary,
      requiredApprovals: projectModal.draft.requiredApprovals,
      maxReviewRounds: projectModal.draft.maxReviewRounds,
    };

    try {
      if (projectModal.mode === "create") {
        await api<{ item: Project }>("/api/projects", {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            workflow: projectModal.draft.workflow,
          }),
        });
      } else if (projectModal.draft.id) {
        const { id, workflow } = projectModal.draft;
        // First, because it can be refused, and then nothing else should have changed.
        const before = state.projects.find((project) => project.id === id);
        if (workflow !== (before?.workflow ?? "agents")) {
          await api(`/api/projects/${id}/workflow`, {
            method: "PUT",
            body: JSON.stringify({ workflow }),
          });
        }
        await api(`/api/projects/${id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      }
      setProjectModal(null);
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save project");
    }
  };

  const openProjectImport = () => {
    setError("");
    setNotice("");
    setProjectImport(emptyProjectImportState());
  };

  const selectProjectImportFile = async (file: File | null) => {
    setProjectImport((current) =>
      current ? { ...current, bundle: null, error: "" } : current,
    );
    if (!file) {
      return;
    }
    if (file.size > maxProjectBundleBytes) {
      // Reading an oversized file would spike memory here and still be rejected
      // by the server, so report the limit before touching the contents.
      setProjectImport((current) =>
        current
          ? {
              ...current,
              bundle: null,
              error: "Project file must be 10 MiB or smaller",
            }
          : current,
      );
      return;
    }
    try {
      const bundle = parseProjectBundleText(await file.text());
      setProjectImport((current) =>
        current ? { ...current, bundle, error: "" } : current,
      );
    } catch (err) {
      setProjectImport((current) =>
        current
          ? {
              ...current,
              bundle: null,
              error:
                err instanceof Error
                  ? err.message
                  : "Failed to read project file",
            }
          : current,
      );
    }
  };

  /** Downloads the project bundle; says whether it worked. */
  const exportProject = async (project: Project): Promise<boolean> => {
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/projects/${project.id}/export`, {
        credentials: "include",
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(body.error ?? `Request failed: ${response.status}`);
      }
      await downloadResponse(response, projectExportFileName(project));
      setNotice(`Project ${project.key} exported successfully.`);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export project");
      return false;
    }
  };

  /**
   * Errors of the archiving are left to the confirmation dialog, which shows
   * them; a reload that fails afterwards is reported on the page.
   */
  const archiveProject = async (project: Project) => {
    await api<{ item: Project }>(`/api/projects/${project.id}/archive`, {
      method: "POST",
    });
    setArchiveProjectTarget(null);
    setProjectModal(null);
    setNotice(
      `Project ${project.key} archived. It is listed under Archived projects.`,
    );
    if (selectedProjectId === project.id && activeView !== "projects") {
      returnToProjects();
    }
    await reloadAfterWrite();
  };

  const restoreProject = async (project: Project) => {
    setError("");
    setNotice("");
    try {
      await api<{ item: Project }>(`/api/projects/${project.id}/restore`, {
        method: "POST",
      });
      await loadState();
      setNotice(
        `Project ${project.key} restored. Its automation stays paused until resumed.`,
      );
      navigateTo({ activeView: "ideas", selectedProjectId: project.id });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to restore project",
      );
    }
  };

  /**
   * Errors of the deletion are left to the confirmation dialog, which shows
   * them; a reload that fails afterwards is reported on the page.
   */
  const deleteProject = async (project: Project) => {
    await api(
      `/api/projects/${project.id}?confirmKey=${encodeURIComponent(project.key)}`,
      { method: "DELETE" },
    );
    setNotice(`Project ${project.key} deleted permanently.`);
    await reloadAfterWrite();
  };

  const submitProjectImport = async (event: FormEvent) => {
    event.preventDefault();
    if (!projectImport?.bundle) {
      return;
    }
    const bundle = projectImport.bundle;
    const preview = projectBundlePreview(bundle, [
      ...state.projects,
      ...archivedProjects,
    ]);
    if (preview.existingProjectArchived) {
      return;
    }
    setProjectImport((current) =>
      current ? { ...current, error: "", isSubmitting: true } : current,
    );
    setError("");
    setNotice("");
    try {
      await api<ImportProjectResult>("/api/projects/import", {
        method: "POST",
        body: JSON.stringify({
          bundle,
          replaceExisting: Boolean(preview.existingProjectId),
        }),
      });
      await loadState();
      setProjectImport(null);
      setNotice(`Project ${bundle.project.key} imported successfully.`);
    } catch (err) {
      setProjectImport((current) =>
        current
          ? {
              ...current,
              error:
                err instanceof Error ? err.message : "Failed to import project",
              isSubmitting: false,
            }
          : current,
      );
    }
  };

  /** A new task of the open project; in a simple one it is on the board from the start. */
  const blankTaskDraft = (): TaskDraft => ({
    ...emptyTaskDraft(),
    status: isSimpleProject(selectedProject) ? "ready" : "idea",
  });

  const openCreateTask = () => {
    if (!selectedProject) {
      returnToProjects();
      return;
    }
    setDescriptionMode("edit");
    setCriteriaMode("edit");
    setTaskModal({
      mode: "create",
      draft: blankTaskDraft(),
      originalDraft: null,
      isFullscreen: false,
    });
  };

  const openEditTask = (idea: Idea) => {
    const project = state.projects.find((item) => item.id === idea.projectId);
    const draft = taskToDraft(idea, project?.key);
    setTaskModal({
      mode: "edit",
      draft,
      originalDraft: { ...draft },
      isFullscreen: false,
    });
  };

  const requestDeleteTask = (idea: Idea, restore: () => void) => {
    const project = state.projects.find((item) => item.id === idea.projectId);
    setTaskViewModal(null);
    setTaskModal(null);
    setDeleteTarget({
      idea,
      taskId: formatTaskKey(project?.key ?? "", idea.taskNumber),
      restore,
    });
  };

  const cancelDeleteTask = () => {
    deleteTarget?.restore();
    setDeleteTarget(null);
  };

  const confirmDeleteTask = async ({ idea, taskId }: DeleteTaskTarget) => {
    const result = await api<{ dependents: string[] }>(
      `/api/ideas/${idea.id}`,
      {
        method: "DELETE",
      },
    );
    setDeleteTarget(null);
    await loadState();
    const unblocked = result.dependents.length;
    setNotice(
      unblocked > 0
        ? `Deleted ${taskId}. ${unblocked} dependent task${unblocked === 1 ? "" : "s"} lost this dependency.`
        : `Deleted ${taskId}.`,
    );
  };

  const updateTaskDraft = (patch: Partial<TaskDraft>) => {
    setTaskModal((current) =>
      current ? { ...current, draft: { ...current.draft, ...patch } } : current,
    );
  };

  const hasTaskModalChanges = () => {
    if (!taskModal) return false;
    // A create draft is compared against a blank one, so closing an untouched
    // "Add Task" dialog does not count as discarding work.
    const baseline =
      taskModal.mode === "create"
        ? blankTaskDraft()
        : (taskModal.originalDraft ?? null);
    if (!baseline) return false;
    const draft = taskModal.draft;
    return (
      draft.title !== baseline.title ||
      draft.description !== baseline.description ||
      draft.acceptanceCriteria !== baseline.acceptanceCriteria ||
      draft.status !== baseline.status ||
      JSON.stringify(draft.labels) !== JSON.stringify(baseline.labels) ||
      JSON.stringify(draft.dependsOn) !== JSON.stringify(baseline.dependsOn) ||
      draft.repositoryLocalPath !== baseline.repositoryLocalPath ||
      draft.repositoryRemoteUrl !== baseline.repositoryRemoteUrl ||
      draft.githubIssueUrl !== baseline.githubIssueUrl ||
      draft.assignee !== baseline.assignee ||
      draft.priority !== baseline.priority ||
      draft.dueAt !== baseline.dueAt ||
      draft.closesAt !== baseline.closesAt
    );
  };

  /** Every close path routes through here, so unsaved edits are never dropped silently. */
  const closeTaskModal = () => {
    if (
      hasTaskModalChanges() &&
      !window.confirm("Discard unsaved changes to this task?")
    ) {
      return;
    }
    setTaskModal(null);
  };

  const saveTaskWithoutClose = async (event: FormEvent) => {
    event.preventDefault();
    if (!taskModal) {
      return;
    }
    setError("");
    const payload = taskDraftToIdeaPayload(
      taskModal.draft,
      taskModal.originalDraft,
    );

    try {
      let savedId = taskModal.draft.id;
      if (taskModal.mode === "create") {
        const created = await api<{ item: Idea }>("/api/ideas", {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            projectId: selectedProject?.id,
          }),
        });
        savedId = created.item.id;
        if (taskModal.draft.status !== "idea") {
          await api(`/api/ideas/${created.item.id}`, {
            method: "PATCH",
            body: JSON.stringify({ status: taskModal.draft.status }),
          });
        }
      } else if (taskModal.draft.id) {
        await api(`/api/ideas/${taskModal.draft.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...payload,
            status: taskModal.draft.status,
          }),
        });
      }
      await loadState();
      // Keep the modal open and mark the draft clean. Switching to edit mode
      // keeps a second save updating the task just created instead of adding
      // another one.
      setTaskModal((current) =>
        current
          ? {
              ...current,
              mode: "edit",
              draft: { ...current.draft, id: savedId },
              originalDraft: { ...current.draft, id: savedId },
            }
          : current,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save task");
    }
  };

  // Assigned every render, below the handlers, so the key listeners above
  // always call the current versions.
  taskModalHandlersRef.current = {
    save: (event: FormEvent) => void saveTaskWithoutClose(event),
    navigate: navigateToAdjacentTask,
    close: closeTaskModal,
  };

  const openCreateNote = () => {
    if (!selectedProject) {
      returnToProjects();
      return;
    }
    setNoteModal({ mode: "create", draft: emptyNoteDraft() });
  };

  const openEditNote = (document: PlanDocument) => {
    setNoteModal({
      mode: "edit",
      draft: {
        id: document.id,
        title: document.title,
        kind: document.kind,
        content: document.content,
        linkedIdeaId: document.linkedIdeaIds[0] ?? "",
      },
    });
  };

  const updateNoteDraft = (patch: Partial<NoteDraft>) => {
    setNoteModal((current) =>
      current ? { ...current, draft: { ...current.draft, ...patch } } : current,
    );
  };

  const setBoardAvailability = async (idea: Idea, available: boolean) => {
    setError("");
    await api(`/api/ideas/${idea.id}/ready`, {
      method: "POST",
      body: JSON.stringify({ available }),
    });
    await loadState();
  };

  const openCardTask = (card: BoardCard) => {
    const idea = state.ideas.find((item) => item.id === card.ideaId);
    if (!idea) {
      setError("Task details are not available for this board card.");
      return;
    }
    setTaskViewModal({ ideaId: idea.id, card });
  };

  const openTaskById = (ideaId: string) => {
    const card = [
      ...boardColumns.flatMap((column) => state.columns[column] ?? []),
      ...state.archivedCards,
    ].find((item) => item.ideaId === ideaId);
    if (card) {
      openCardTask(card);
    } else {
      const idea = state.ideas.find((item) => item.id === ideaId);
      if (idea) openEditTask(idea);
    }
  };

  const pauseAutomation = async (reason: string) => {
    if (!selectedProject) return;
    setError("");
    try {
      await api(`/api/projects/${selectedProject.id}/automation/pause`, {
        method: "POST",
        body: JSON.stringify(reason ? { reason } : {}),
      });
      setNotice(`Paused automation of ${selectedProject.key}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to pause automation",
      );
    }
    setWorkersVersion((version) => version + 1);
  };

  const resumeAutomation = async () => {
    if (!selectedProject) return;
    setError("");
    try {
      await api(`/api/projects/${selectedProject.id}/automation/resume`, {
        method: "POST",
      });
      setNotice(`Resumed automation of ${selectedProject.key}.`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to resume automation",
      );
    }
    setWorkersVersion((version) => version + 1);
  };

  const stopWorker = async (worker: Worker) => {
    setError("");
    try {
      await api(`/api/workers/${worker.id}/stop`, { method: "POST" });
      setNotice(`Asked ${worker.name} to stop.`);
      // An offline worker is removed at once and its tasks go back to
      // Planned; the worker poll restarts below and would not notice.
      await loadState({ background: true }).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to stop worker");
    }
    setWorkersVersion((version) => version + 1);
  };

  /** Removes an offline worker; tasks it still held go back to Planned. */
  const removeWorker = async (worker: Worker) => {
    setError("");
    try {
      await api(`/api/workers/${worker.id}`, { method: "DELETE" });
      setNotice(`Removed ${worker.name}.`);
      await loadState({ background: true }).catch(() => undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove worker");
    }
    setWorkersVersion((version) => version + 1);
  };

  const removeOfflineWorkers = async () => {
    if (!selectedProject) return;
    setError("");
    try {
      const removed = await api<RemovedWorkersResponse>(
        `/api/workers/remove-offline?projectId=${encodeURIComponent(selectedProject.id)}`,
        { method: "POST" },
      );
      const count = removed.items.length;
      setNotice(
        `Removed ${count} offline ${count === 1 ? "worker" : "workers"}.`,
      );
      await loadState({ background: true }).catch(() => undefined);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to remove offline workers",
      );
    }
    setWorkersVersion((version) => version + 1);
  };

  /** Stops the automated run of a claimed card; the task returns to Planned. */
  const cancelRun = async (card: BoardCard) => {
    if (
      !window.confirm(
        `Cancel the run of ${card.title}? The task returns to Planned.`,
      )
    ) {
      return;
    }
    setError("");
    setNotice("");
    try {
      // Guarded by the card this board shows: a newer run is not cancelled blindly.
      await api(`/api/board/${card.id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ expectedUpdatedAt: card.updatedAt }),
      });
      await loadState();
      setNotice(`Cancelled the run of ${card.title}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to cancel the run");
    }
    setWorkersVersion((version) => version + 1);
  };

  const archiveCard = async (card: BoardCard) => {
    setError("");
    setNotice("");
    try {
      await api(`/api/board/${card.id}/archive`, { method: "POST" });
      await loadState();
      setNotice(`Archived ${card.title}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive card");
    }
  };

  const confirmArchiveDone = async ({ projectId }: ArchiveDoneTarget) => {
    const result = await api<{ items: BoardCard[] }>(
      "/api/board/archive-done",
      { method: "POST", body: JSON.stringify({ projectId }) },
    );
    // The cards are archived: close the dialog before refreshing, so a
    // refresh failure is reported globally instead of inside the dialog.
    setArchiveDoneTarget(null);
    const count = result.items.length;
    setNotice(`Archived ${count} done card${count === 1 ? "" : "s"}.`);
    try {
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load board");
    }
  };

  const unarchiveCard = async (card: BoardCard) => {
    setError("");
    setNotice("");
    try {
      await api(`/api/board/${card.id}/unarchive`, { method: "POST" });
      await loadState();
      setNotice(`Restored ${card.title} to Done.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to unarchive card");
    }
  };

  const archivedCardForRow = (row: ArchivedTaskRow) =>
    state.archivedCards.find((card) => card.id === row.cardId);

  /**
   * A card's task key and the keys of the unfinished tasks it depends on, named
   * from `ideas`. Pass the card a write returned: its `blockedBy` is what the
   * write saw, while the board's copy may predate a dependency change.
   */
  const planningOf = (card: BoardCard, ideas: Map<string, Idea>) => {
    const project = state.projects.find((item) => item.id === card.projectId);
    const idea = card.ideaId ? ideas.get(card.ideaId) : undefined;
    return {
      task:
        project && idea
          ? formatTaskId(project.key, idea.taskNumber)
          : card.title,
      waitingFor: dependencyLinks(
        card.blockedBy,
        ideas,
        project?.key ?? "",
      ).map((link) => link.taskId),
    };
  };

  /**
   * Reloads the board after a write that succeeded and returns the reloaded
   * tasks. A failed reload is reported, and the tasks already shown are returned.
   */
  const reloadAfterWrite = async (): Promise<Map<string, Idea>> => {
    try {
      const ideas = await loadState();
      return new Map(ideas.map((idea) => [idea.id, idea]));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load board");
      return ideaById;
    }
  };

  /**
   * Plans the Ready cards the dialog was opened for in one all-or-nothing batch,
   * each guarded by the card the board showed. A stale card, or one removed
   * meanwhile, refuses the whole batch: the dialog closes and the board reloads,
   * so the column is checked again. Other errors are thrown for the dialog.
   */
  const confirmPlanReady = async ({ cards }: PlanReadyTarget) => {
    const batch = cards.slice(0, planReadyLimit);
    let planned: BoardCard[];
    try {
      ({ items: planned } = await api<{ items: BoardCard[] }>(
        "/api/board/batch",
        {
          method: "POST",
          body: JSON.stringify({
            items: batch.map((card) => ({
              id: card.id,
              column: "planned",
              expectedUpdatedAt: card.updatedAt,
            })),
          }),
        },
      ));
    } catch (err) {
      if (!isConflict(err) && !isNotFound(err)) throw err;
      setPlanReadyTarget(null);
      await loadState().catch(() => undefined);
      setError(
        `${err.message}. The board was reloaded; check the cards again.`,
      );
      return;
    }
    // The cards are planned: close the dialog before refreshing, so a refresh
    // failure is reported globally instead of inside the dialog.
    setPlanReadyTarget(null);
    const ideas = await reloadAfterWrite();
    const waiting = planned
      .map((card) => planningOf(card, ideas))
      .filter((planning) => planning.waitingFor.length > 0)
      .map((planning) => planning.task);
    setNotice(plannedManyNotice(planned.length, waiting));
  };

  const moveCard = async (card: BoardCard, column: BoardColumn) => {
    setError("");
    await api(`/api/board/${card.id}`, {
      method: "PATCH",
      body: JSON.stringify({ column }),
    });
    await loadState();
  };

  /**
   * Hands a Ready card to the workers by putting it in Planned, the way a drop
   * does. Guarded by the card this board shows, and the notice says whether a
   * worker picks it up or which unfinished dependencies it waits for. The
   * card's Plan action is disabled until its request finishes, so a second
   * click never sends a second, stale write.
   */
  const planCard = async (card: BoardCard) => {
    if (planningCardIdsRef.current.has(card.id)) return;
    const setPlanning = (planning: boolean) => {
      if (planning) planningCardIdsRef.current.add(card.id);
      else planningCardIdsRef.current.delete(card.id);
      setPlanningCardIds(new Set(planningCardIdsRef.current));
    };
    setPlanning(true);
    try {
      await planCardOnce(card);
    } finally {
      setPlanning(false);
    }
  };

  const planCardOnce = async (card: BoardCard) => {
    setError("");
    setNotice("");
    let planned: BoardCard;
    try {
      ({ item: planned } = await api<{ item: BoardCard }>(
        `/api/board/${card.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            column: "planned",
            expectedUpdatedAt: card.updatedAt,
          }),
        },
      ));
    } catch (err) {
      // Reload first: a reload clears the error.
      await loadState().catch(() => undefined);
      setError(
        err instanceof Error
          ? `${err.message}. The board was reloaded; check the card again.`
          : "Failed to plan card",
      );
      return;
    }
    // The card is planned: a failed reload is reported as such, not as a
    // failed plan.
    const { task, waitingFor } = planningOf(planned, await reloadAfterWrite());
    setNotice(plannedNotice(task, waitingFor));
  };

  /**
   * Putting a blocked card in Planned by hand unblocks it and resets its failed
   * attempts. Guarded by the card this board shows, so a stale board never pulls
   * a card a runner claimed meanwhile out of its run.
   */
  const unblockCard = async (card: BoardCard) => {
    setError("");
    setNotice("");
    try {
      await api(`/api/board/${card.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          column: "planned",
          expectedUpdatedAt: card.updatedAt,
        }),
      });
      await loadState();
      setNotice(`Unblocked ${card.title}.`);
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message}. The board was reloaded; check the card again.`
          : "Failed to unblock card",
      );
      await loadState().catch(() => undefined);
    }
  };

  /**
   * After a stale answer or feedback was refused: reloads the board and shows
   * the dialog the current card, so the draft is checked against what changed
   * (a newer question, a newer review) before it is sent again. Returns the
   * message for the dialog, or null when the dialog no longer applies and was
   * closed with the message on the board.
   */
  const refreshConversationTarget = async (
    card: BoardCard,
    setTarget: (card: BoardCard | null) => void,
    stillApplies: (card: BoardCard) => boolean,
  ) => {
    await loadState().catch(() => undefined);
    const current = await api<{ item: BoardCard }>(`/api/board/${card.id}`)
      .then((result) => result.item)
      .catch(() => null);
    const message = `${card.title} changed since you opened it. The board was reloaded; check the card again.`;
    if (current && stillApplies(current)) {
      setTarget(current);
      return message;
    }
    setTarget(null);
    setError(message);
    return null;
  };

  /**
   * Answers the agent's question; the task goes back to Planned. Guarded by the
   * card the dialog shows, so an answer never lands on a newer question. Throws
   * for the dialog.
   */
  const answerQuestion = async (card: BoardCard, answer: string) => {
    try {
      await api(`/api/board/${card.id}/answer`, {
        method: "POST",
        body: JSON.stringify({ answer, expectedUpdatedAt: card.updatedAt }),
      });
    } catch (err) {
      if (!isConflict(err)) throw err;
      const message = await refreshConversationTarget(
        card,
        setAnswerTarget,
        (current) => Boolean(current.question),
      );
      if (message) throw new Error(message);
      return;
    }
    setAnswerTarget(null);
    setNotice(`Answered ${card.title}; it is planned again.`);
    await loadState();
  };

  /** Counts the person's approval against the head shown when the dialog opened. */
  const approveReview = async (card: BoardCard, note: string) => {
    try {
      await api(`/api/board/${card.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ note, expectedUpdatedAt: card.updatedAt }),
      });
    } catch (err) {
      if (!isConflict(err)) throw err;
      const message = await refreshConversationTarget(
        card,
        setApproveTarget,
        (current) => current.column === "review",
      );
      throw new Error(
        message ||
          "The review changed. Check the current card before approving again.",
      );
    }
    setApproveTarget(null);
    setNotice(`Approved ${card.title}.`);
    await loadState();
  };

  /** Sends the reviewed task back with feedback, guarded against a newer review. */
  const requestRework = async (card: BoardCard, feedback: string) => {
    try {
      await api(`/api/board/${card.id}/rework`, {
        method: "POST",
        body: JSON.stringify({ feedback, expectedUpdatedAt: card.updatedAt }),
      });
    } catch (err) {
      if (!isConflict(err)) throw err;
      const message = await refreshConversationTarget(
        card,
        setReworkTarget,
        (current) =>
          current.column === "review" || current.column === "pr_ready",
      );
      if (message) throw new Error(message);
      return;
    }
    setReworkTarget(null);
    setNotice(`Sent ${card.title} back for rework.`);
    await loadState();
  };

  /** A move by hand, dragged or picked from a card's Move to menu. */
  const moveCardByHand = async (card: BoardCard, column: BoardColumn) => {
    if (card.column === column) {
      return;
    }
    // A reviewed task goes back with feedback, so the next run knows what to change.
    if (
      (card.column === "review" || card.column === "pr_ready") &&
      column === "planned"
    ) {
      setReworkTarget(card);
      return;
    }
    await moveCard(card, column);
  };

  const dropCard = async (column: BoardColumn) => {
    const card = boardColumns
      .flatMap((boardColumn) => projectColumns[boardColumn] ?? [])
      .find((item) => item.id === draggingCardId);
    setDraggingCardId("");
    setDragOverColumn(null);
    if (card) {
      await moveCardByHand(card, column);
    }
  };

  const saveNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!noteModal) {
      return;
    }
    setError("");
    const payload = {
      projectId: selectedProject?.id,
      title: noteModal.draft.title,
      content: noteModal.draft.content,
      kind: noteModal.draft.kind,
      linkedIdeaIds: noteModal.draft.linkedIdeaId
        ? [noteModal.draft.linkedIdeaId]
        : [],
    };

    if (noteModal.mode === "create") {
      await api("/api/documents", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    } else if (noteModal.draft.id) {
      await api(`/api/documents/${noteModal.draft.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
    }
    setNoteModal(null);
    await loadState();
  };

  return (
    <main
      className={`shell ${activeView === "projects" || activeView === "archivedProjects" || showsPlan ? "home-shell" : "project-shell"}${showsPlan ? " plan-shell" : ""}`}
    >
      <header className="app-topbar">
        <a
          className="app-brand"
          href={formatNavigationPath({
            activeView: "projects",
            selectedProjectId: "",
          })}
          onClick={(event) => {
            event.preventDefault();
            returnToProjects();
          }}
        >
          <span className="app-brand-mark">
            <img src={vibepodIconUrl} alt="" />
          </span>
          <span>vibepod-board</span>
        </a>
        <nav className="app-topnav" aria-label="Main">
          {(
            [
              // The plan shows its pages while it is open, else the way to it.
              ...(showsPlan
                ? planViews.map((view) => [view, planViewNames[view]] as const)
                : [["today", "My plan"] as const]),
              ["projects", "Projects"],
              ["archivedProjects", "Archived projects"],
            ] as const
          )
            .filter(
              ([view]) =>
                view !== "archivedProjects" || (isAdmin && !showsPlan),
            )
            .map(([view, label]) => (
              <a
                key={view}
                className={activeView === view ? "active" : ""}
                aria-current={activeView === view ? "page" : undefined}
                href={formatNavigationPath({
                  activeView: view,
                  selectedProjectId: "",
                })}
                onClick={(event) => {
                  event.preventDefault();
                  navigateTo({ activeView: view, selectedProjectId: "" });
                }}
              >
                {label}
              </a>
            ))}
        </nav>
        <Select
          className="project-jump"
          aria-label="Project"
          placeholder={
            state.projects.length > 0 ? "Select project" : "No projects"
          }
          value={selectedProject?.id ?? null}
          onChange={selectProject}
          data={projectOptions}
          searchable
          nothingFoundMessage="No projects"
          leftSection={<FolderKanban size={16} />}
        />
        <Group className="app-topbar-actions" gap="xs">
          <Switch
            className="theme-switch"
            aria-label="Toggle dark theme"
            checked={isDarkTheme}
            onChange={() => toggleColorScheme()}
            color="teal"
            size="md"
            onLabel={<Moon size={14} />}
            offLabel={<Sun size={14} />}
          />
          <Button
            type="button"
            variant="light"
            color="gray"
            leftSection={<PlugZap size={16} />}
            onClick={() => setIsMcpGuideOpen(true)}
          >
            MCP Integration
          </Button>
          <Button
            type="button"
            variant="light"
            color="gray"
            leftSection={<KeyRound size={16} />}
            onClick={() => void openTokenManager()}
          >
            API Tokens
          </Button>
          {isAdmin && (
            <Button
              type="button"
              variant="light"
              color="gray"
              leftSection={<UsersIcon size={16} />}
              onClick={() => setIsUsersOpen(true)}
            >
              Users
            </Button>
          )}
          {!isAdmin && (
            <Button
              type="button"
              variant="light"
              color="gray"
              leftSection={<KeyRound size={16} />}
              onClick={() => setIsPasswordDialogOpen(true)}
            >
              Change Password
            </Button>
          )}
          <Button
            type="button"
            variant="subtle"
            color="gray"
            leftSection={<LogOut size={16} />}
            onClick={() => void logoutAdmin()}
          >
            Logout
          </Button>
        </Group>
      </header>

      {showProjectSidebar && (
        <Sidebar
          activeView={activeView}
          selectedProject={selectedProject ?? null}
          navigateTo={navigateTo}
        />
      )}

      {showsPlan && (
        <PlanPages
          view={activeView}
          taskKey={planTaskKey}
          from={cameFrom() ?? "focus"}
          projects={state.projects}
          boardVersion={loadCount}
          onView={openPlanView}
          onTask={(taskKey, options) =>
            navigateTo(
              { activeView: "focus", selectedProjectId: "", taskKey },
              { from: activeView, ...options },
            )
          }
          onBack={() =>
            cameFrom()
              ? window.history.back()
              : navigateTo(
                  { activeView: "focus", selectedProjectId: "" },
                  { replace: true },
                )
          }
          onProjects={returnToProjects}
          onEdit={(task) => void editPlannedTask(task)}
          onChanged={() => {
            isBoardStale.current = true;
          }}
        />
      )}

      <Workspace isShown={!showsPlan}>
        <header className="topbar">
          <div>
            <Title order={2}>{viewTitle(activeView, selectedProject)}</Title>
            <Text c="dimmed">
              {activeView === "projects"
                ? `${state.projects.length} projects`
                : activeView === "archivedProjects"
                  ? `${archivedProjects.length} archived projects`
                  : `${listedProjectIdeas.length} tasks, ${countCards(projectColumns)} cards, ${projectDocuments.length} notes`}
            </Text>
          </div>
          <Group className="topbar-actions" gap="xs">
            {activeView === "projects" && isAdmin && (
              <>
                <Button
                  type="button"
                  variant="light"
                  leftSection={<Upload size={18} />}
                  onClick={openProjectImport}
                >
                  Import Project
                </Button>
                <Button
                  type="button"
                  leftSection={<Plus size={18} />}
                  onClick={openCreateProject}
                >
                  Add Project
                </Button>
              </>
            )}
            {activeView === "ideas" && selectedProject && (
              <Button
                type="button"
                leftSection={<Plus size={18} />}
                onClick={openCreateTask}
              >
                Add Task
              </Button>
            )}
            {activeView === "documents" && selectedProject && (
              <Button
                type="button"
                leftSection={<Plus size={18} />}
                onClick={openCreateNote}
              >
                Add Note
              </Button>
            )}
            {activeView !== "projects" &&
              selectedProject &&
              !isSimpleProject(selectedProject) && (
                <WorkersIndicator
                  workers={workers}
                  automation={automation ?? null}
                  onOpenTask={openTaskById}
                  onStop={stopWorker}
                  onRemove={removeWorker}
                  onRemoveOffline={removeOfflineWorkers}
                  onPause={pauseAutomation}
                  onResume={resumeAutomation}
                />
              )}
            <ActionIcon
              variant="light"
              color="gray"
              size={40}
              aria-label="Refresh"
              onClick={() => loadState()}
            >
              <RefreshCcw size={18} />
            </ActionIcon>
          </Group>
        </header>

        {error && (
          <Alert color="red" variant="light">
            {error}
          </Alert>
        )}
        {notice && (
          <Alert color="green" variant="light">
            {notice}
          </Alert>
        )}
        {isLoading ? (
          <Alert color="blue" variant="light">
            Loading board...
          </Alert>
        ) : null}

        {activeView === "projects" && (
          <>
            {state.projects.length === 0 && (
              <Paper className="empty-state" withBorder radius="md" p="lg">
                <Stack gap="sm" align="flex-start">
                  <Title order={3}>No projects yet</Title>
                  {isAdmin ? (
                    <>
                      <Text c="dimmed">
                        Create a project to start adding tasks, board cards, and
                        notes.
                      </Text>
                      <Button
                        type="button"
                        leftSection={<Plus size={18} />}
                        onClick={openCreateProject}
                      >
                        Add Project
                      </Button>
                    </>
                  ) : (
                    <Text c="dimmed">
                      No project is assigned to you yet. Ask the admin for
                      access.
                    </Text>
                  )}
                </Stack>
              </Paper>
            )}
            <SimpleGrid cols={{ base: 1, sm: 2, xl: 3 }} spacing="lg">
              {state.projects.map((project) => {
                const counts = projectCounts(project.id, state);
                return (
                  <Card
                    className="project-card"
                    key={project.id}
                    withBorder
                    shadow="sm"
                    padding="xl"
                    radius="md"
                    role="button"
                    tabIndex={0}
                    onClick={() => openProject(project, "ideas")}
                    onKeyDown={(event) => {
                      if (
                        event.target === event.currentTarget &&
                        (event.key === "Enter" || event.key === " ")
                      ) {
                        event.preventDefault();
                        openProject(project, "ideas");
                      }
                    }}
                  >
                    <Stack h="100%" gap="md">
                      <Group
                        align="flex-start"
                        justify="space-between"
                        gap="md"
                      >
                        <Box>
                          <Badge variant="light" color="gray" mb="xs">
                            {project.key}
                          </Badge>
                          <Title order={3}>{project.title}</Title>
                          <Text c="dimmed" mt={6} lineClamp={3}>
                            {project.summary || "No summary yet."}
                          </Text>
                        </Box>
                        <ThemeIcon
                          variant="light"
                          color="blue"
                          size={42}
                          radius="md"
                        >
                          <FolderKanban size={22} />
                        </ThemeIcon>
                      </Group>
                      <Group gap="xs">
                        <Badge variant="light" color="green">
                          {counts.tasks} tasks
                        </Badge>
                        <Badge variant="light" color="blue">
                          {counts.cards} cards
                        </Badge>
                        <Badge variant="light" color="grape">
                          {counts.notes} notes
                        </Badge>
                      </Group>
                      <Group mt="auto" justify="flex-end">
                        {isAdmin && (
                          <>
                            <Button
                              type="button"
                              variant="light"
                              color="gray"
                              leftSection={<Download size={16} />}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                void exportProject(project);
                              }}
                            >
                              Export
                            </Button>
                            <Button
                              type="button"
                              variant="light"
                              color="gray"
                              leftSection={<Pencil size={16} />}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                openEditProject(project);
                              }}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="light"
                              color="orange"
                              leftSection={<Archive size={16} />}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                setArchiveProjectTarget(project);
                              }}
                            >
                              Archive
                            </Button>
                          </>
                        )}
                        <Button
                          type="button"
                          component="a"
                          href={formatNavigationPath({
                            activeView: "board",
                            selectedProjectId: project.id,
                          })}
                          variant="light"
                          leftSection={<Columns3 size={16} />}
                          onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            openProject(project, "board");
                          }}
                        >
                          Board
                        </Button>
                      </Group>
                    </Stack>
                  </Card>
                );
              })}
            </SimpleGrid>
          </>
        )}

        {activeView === "archivedProjects" && !isAdmin && (
          <Alert color="blue" variant="light">
            Only the admin sees archived projects.
          </Alert>
        )}
        {activeView === "archivedProjects" && isAdmin && (
          <ArchivedProjectsView
            projects={archivedProjects}
            loaded={archivedProjectsLoaded}
            loadFailed={archivedProjectsFailed}
            projectId={selectedProjectId}
            reloadKey={loadCount}
            navigateTo={navigateTo}
            onExport={exportProject}
            onRestore={restoreProject}
            onDelete={deleteProject}
          />
        )}

        {activeView !== "projects" &&
          activeView !== "archivedProjects" &&
          !selectedProject && (
            <Paper className="empty-state" withBorder radius="md" p="lg">
              <Stack gap="sm" align="flex-start">
                {archivedProjects.some(
                  (project) => project.id === selectedProjectId,
                ) ? (
                  <>
                    <Title order={3}>This project is archived</Title>
                    <Text c="dimmed">
                      Archived projects are read-only and listed under Archived
                      projects, where they can be opened, exported, restored or
                      deleted.
                    </Text>
                    <Button
                      type="button"
                      leftSection={<Archive size={18} />}
                      onClick={() =>
                        navigateTo({
                          activeView: "archivedProjects",
                          selectedProjectId,
                        })
                      }
                    >
                      Open Archived Project
                    </Button>
                  </>
                ) : (
                  <>
                    <Title order={3}>Select a project</Title>
                    <Text c="dimmed">
                      Tasks, board cards, and notes live inside a project.
                    </Text>
                    <Button
                      type="button"
                      leftSection={<FolderKanban size={18} />}
                      onClick={returnToProjects}
                    >
                      View Projects
                    </Button>
                  </>
                )}
              </Stack>
            </Paper>
          )}

        {activeView === "ideas" && selectedProject && (
          <Stack gap="sm">
            <Paper className="task-filters" withBorder radius="md" p="md">
              <Group justify="space-between" align="center" gap="sm" mb="sm">
                <Text size="sm" fw={600} c="dimmed">
                  {visibleProjectIdeas.length} of {listedProjectIdeas.length}{" "}
                  tasks
                </Text>
                <SegmentedControl
                  className="task-view-switch"
                  size="sm"
                  value={taskViewMode}
                  onChange={(value) => setTaskViewMode(value as TaskViewMode)}
                  data={[
                    {
                      value: "list",
                      label: (
                        <Group gap={6} wrap="nowrap">
                          <List size={14} aria-hidden />
                          <span>List</span>
                        </Group>
                      ),
                    },
                    {
                      value: "tree",
                      label: (
                        <Group gap={6} wrap="nowrap">
                          <Network size={14} aria-hidden />
                          <span>Tree</span>
                        </Group>
                      ),
                    },
                  ]}
                  aria-label="Task view mode"
                />
              </Group>
              <SimpleGrid cols={{ base: 1, sm: 2, lg: 5 }} spacing="sm">
                <TextInput
                  label="Search"
                  placeholder="Search ID, title, details, labels"
                  value={taskSearch}
                  onChange={(event) => setTaskSearch(event.currentTarget.value)}
                />
                <Select
                  label="Sort"
                  value={taskSort}
                  onChange={(value) =>
                    setTaskSort((value ?? "created_desc") as TaskSortOption)
                  }
                  data={[
                    { value: "created_desc", label: "Latest added" },
                    { value: "updated_desc", label: "Recently updated" },
                    { value: "due_asc", label: "Due first" },
                    { value: "priority_asc", label: "Priority" },
                    { value: "title_asc", label: "Title A-Z" },
                    { value: "status_asc", label: "Status" },
                    { value: "rating_desc", label: "Rating" },
                    { value: "dependency_asc", label: "Dependency order" },
                  ]}
                />
                <Select
                  label="Status"
                  value={taskStatusFilter}
                  onChange={(value) =>
                    setTaskStatusFilter((value ?? "") as IdeaStatus | "")
                  }
                  data={[
                    { value: "", label: "All statuses" },
                    ...ideaStatuses.map((status) => ({
                      value: status,
                      label: status,
                    })),
                  ]}
                />
                <Select
                  label="Label"
                  value={taskLabelFilter}
                  onChange={(value) => setTaskLabelFilter(value ?? "")}
                  data={[
                    { value: "", label: "All labels" },
                    ...taskLabelOptions.map((label) => ({
                      value: label,
                      label,
                    })),
                  ]}
                />
                <Select
                  className="task-assignee-filter"
                  label="Assignee"
                  value={activeAssigneeFilter}
                  onChange={(value) => setAssigneeFilter(value ?? "")}
                  data={assigneeOptions}
                />
              </SimpleGrid>
            </Paper>
            {listedProjectIdeas.length === 0 && (
              <Paper
                className="empty-state inline"
                withBorder
                radius="md"
                p="md"
              >
                <Text c="dimmed">No tasks in this project yet.</Text>
              </Paper>
            )}
            {listedProjectIdeas.length > 0 &&
              visibleProjectIdeas.length === 0 && (
                <Paper
                  className="empty-state inline"
                  withBorder
                  radius="md"
                  p="md"
                >
                  <Text c="dimmed">No tasks match the current filters.</Text>
                </Paper>
              )}
            {taskViewMode === "tree" && visibleProjectIdeas.length > 0 && (
              <TaskGraph
                tasks={visibleProjectIdeas}
                projectKey={selectedProject.key}
                cardColumns={projectCardColumns}
                onOpenTask={openEditTask}
              />
            )}
            {taskViewMode === "list" &&
              visibleProjectIdeas.map((idea) => {
                const taskCard = taskListCardView(
                  idea,
                  state.columns,
                  selectedProject.key,
                );
                const linkedCard = Object.values(state.columns)
                  .flat()
                  .find((card) => card.ideaId === idea.id);
                return (
                  <Card
                    className="item task-list-card"
                    withBorder
                    shadow="xs"
                    radius="md"
                    padding={0}
                    key={taskCard.id}
                  >
                    <Box
                      className="task-card-edit-area"
                      role="button"
                      tabIndex={0}
                      onClick={() => openEditTask(idea)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openEditTask(idea);
                        }
                      }}
                    >
                      <Group
                        align="flex-start"
                        justify="space-between"
                        gap="sm"
                      >
                        <Box className="task-card-title">
                          <Group
                            className="task-card-title-row"
                            gap="xs"
                            wrap="nowrap"
                          >
                            <Badge variant="light" color="gray" size="sm">
                              {taskCard.taskId}
                            </Badge>
                            <Title order={3} className="list-entry-title">
                              {taskCard.title}
                            </Title>
                            {taskCard.isBlocked &&
                              blockedBadge(taskCard.blockedByCount)}
                            {githubIssueBadge(idea)}
                            {linkedCard && pullRequestBadge(linkedCard)}
                          </Group>
                          <TaskDateBadges
                            priority={idea.priority}
                            dueAt={idea.dueAt}
                            closesAt={idea.closesAt}
                            completedAt={linkedCard?.completedAt}
                          />
                          {labelBadges(taskCard.labels)}
                          {idea.assignee && (
                            <Badge
                              className="task-card-assignee"
                              leftSection={<UserRound size={12} aria-hidden />}
                              variant="light"
                              color="grape"
                              size="sm"
                              mt="xs"
                            >
                              {idea.assignee}
                            </Badge>
                          )}
                          {idea.readinessScore !== undefined && (
                            <Badge
                              variant="light"
                              color={
                                isReadinessStale(idea)
                                  ? "gray"
                                  : readinessColor(idea.readinessScore)
                              }
                              size="sm"
                              opacity={isReadinessStale(idea) ? 0.6 : 1}
                              mt="xs"
                              style={{ cursor: "pointer" }}
                              role="button"
                              tabIndex={0}
                              aria-label={`Show readiness history for ${idea.title}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                setReadinessModal({
                                  ideaId: idea.id,
                                  ideaTitle: idea.title,
                                });
                              }}
                              onKeyDown={(event) => {
                                if (
                                  event.key === "Enter" ||
                                  event.key === " "
                                ) {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  setReadinessModal({
                                    ideaId: idea.id,
                                    ideaTitle: idea.title,
                                  });
                                }
                              }}
                            >
                              {idea.readinessScore}/10
                              {isReadinessStale(idea) ? " · stale" : ""}
                            </Badge>
                          )}
                        </Box>
                        {stateBadge(
                          selectedProject,
                          taskCard.status,
                          linkedCard,
                          "sm",
                        )}
                      </Group>
                    </Box>
                    {!isSimpleProject(selectedProject) && (
                      <Box
                        className="task-ready-control"
                        onClick={(event) => event.stopPropagation()}
                        onPointerDown={(event) => event.stopPropagation()}
                      >
                        <Checkbox
                          label="Ready"
                          checked={taskCard.isReady}
                          onChange={(event) =>
                            void setBoardAvailability(
                              idea,
                              event.currentTarget.checked,
                            )
                          }
                        />
                      </Box>
                    )}
                  </Card>
                );
              })}
          </Stack>
        )}

        {activeView === "board" && selectedProject && (
          <Stack className="board-shell" gap="sm">
            <Paper className="board-title" withBorder radius="md" p="md">
              <Group align="center" justify="space-between" gap="md">
                <Box>
                  <Title order={3}>{selectedProject.title}</Title>
                  <Text c="dimmed" size="sm">
                    Kanban board
                  </Text>
                </Box>
                <Group align="flex-end" gap="sm" wrap="nowrap">
                  <Select
                    className="board-assignee-filter"
                    label="Assignee"
                    size="sm"
                    value={activeAssigneeFilter}
                    onChange={(value) => setAssigneeFilter(value ?? "")}
                    data={assigneeOptions}
                  />
                  <Badge variant="light" color="blue">
                    {isBoardFiltered
                      ? `${countCards(visibleProjectColumns)} of ${countCards(projectColumns)} cards`
                      : `${countCards(projectColumns)} cards`}
                  </Badge>
                </Group>
              </Group>
              <TextInput
                className="board-search"
                mt="sm"
                label="Search"
                placeholder="Search ID, title, details, labels"
                value={boardSearch}
                onChange={(event) =>
                  changeBoardSearch(event.currentTarget.value)
                }
              />
            </Paper>
            {isPhoneBoard && shownBoardColumn && (
              <Paper
                className="board-column-picker"
                withBorder
                radius="md"
                p="sm"
              >
                <NativeSelect
                  label="Column"
                  size="md"
                  value={shownBoardColumn}
                  onChange={(event) =>
                    pickBoardColumn(event.currentTarget.value as BoardColumn)
                  }
                  data={projectBoardColumns.map((column) => ({
                    value: column,
                    label: `${columnLabel(selectedProject, column)} (${visibleProjectColumns[column]?.length ?? 0})`,
                  }))}
                />
              </Paper>
            )}
            <div className={`board ${isPhoneBoard ? "is-single-column" : ""}`}>
              {shownColumns.map((column) => (
                <Paper
                  className={`column ${dragOverColumn === column ? "drop-active" : ""}`}
                  withBorder
                  radius="md"
                  p={0}
                  key={column}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setDragOverColumn(column);
                  }}
                  onDragLeave={(event) => {
                    const relatedTarget = event.relatedTarget;
                    if (
                      relatedTarget instanceof Node &&
                      event.currentTarget.contains(relatedTarget)
                    ) {
                      return;
                    }
                    setDragOverColumn(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    void dropCard(column);
                  }}
                >
                  <Group className="column-head" justify="space-between" p="sm">
                    <Title className="column-title" order={4}>
                      {columnLabel(selectedProject, column)}
                    </Title>
                    <Group gap={6} wrap="nowrap">
                      {column === "ready" &&
                        !isSimpleProject(selectedProject) &&
                        (projectColumns.ready?.length ?? 0) > 0 && (
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            aria-label="Plan all ready tasks"
                            title="Plan all ready tasks"
                            onClick={() =>
                              setPlanReadyTarget({
                                projectTitle: selectedProject.title,
                                cards: projectColumns.ready,
                              })
                            }
                          >
                            <Send size={16} />
                          </ActionIcon>
                        )}
                      {column === "done" &&
                        (projectColumns.done?.length ?? 0) > 0 && (
                          <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            aria-label="Archive all done"
                            title="Archive all done"
                            onClick={() =>
                              setArchiveDoneTarget({
                                projectId: selectedProject.id,
                                projectTitle: selectedProject.title,
                                count: projectColumns.done.length,
                              })
                            }
                          >
                            <Archive size={16} />
                          </ActionIcon>
                        )}
                      <Badge variant="light" color="gray">
                        {isBoardFiltered
                          ? `${visibleProjectColumns[column]?.length ?? 0} / ${projectColumns[column]?.length ?? 0}`
                          : (projectColumns[column]?.length ?? 0)}
                      </Badge>
                    </Group>
                  </Group>
                  <Stack className="column-card-list" gap="xs" p="sm">
                    {(visibleProjectColumns[column] ?? []).map((card) => {
                      const linkedIdea = state.ideas.find(
                        (idea) => idea.id === card.ideaId,
                      );
                      const cardTaskId = linkedIdea
                        ? formatTaskId(
                            selectedProject.key,
                            linkedIdea.taskNumber,
                          )
                        : null;
                      return (
                        <Card
                          className="compact-card"
                          key={card.id}
                          withBorder
                          shadow="xs"
                          padding="sm"
                          radius="md"
                          role="button"
                          tabIndex={0}
                          draggable={!isPhoneBoard}
                          aria-grabbed={draggingCardId === card.id}
                          onClick={() => openCardTask(card)}
                          onDragStart={(event) => {
                            setDraggingCardId(card.id);
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", card.id);
                          }}
                          onDragEnd={() => {
                            setDraggingCardId("");
                            setDragOverColumn(null);
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.target === event.currentTarget &&
                              (event.key === "Enter" || event.key === " ")
                            ) {
                              event.preventDefault();
                              openCardTask(card);
                            }
                          }}
                        >
                          <Stack gap="xs">
                            {isPhoneBoard ? (
                              <Group
                                gap="xs"
                                justify="space-between"
                                wrap="nowrap"
                                align="flex-start"
                              >
                                <Title order={4}>{card.title}</Title>
                                <Menu position="bottom-end" withinPortal>
                                  <Menu.Target>
                                    <ActionIcon
                                      variant="subtle"
                                      color="gray"
                                      size="md"
                                      aria-label={`Move ${card.title} to…`}
                                      title="Move to…"
                                      onClick={(event) =>
                                        event.stopPropagation()
                                      }
                                      onKeyDown={(event) =>
                                        event.stopPropagation()
                                      }
                                    >
                                      <ArrowRightLeft size={16} />
                                    </ActionIcon>
                                  </Menu.Target>
                                  <Menu.Dropdown
                                    onClick={(event) => event.stopPropagation()}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    <Menu.Label>Move to…</Menu.Label>
                                    {projectBoardColumns
                                      .filter((target) => target !== column)
                                      .map((target) => (
                                        <Menu.Item
                                          key={target}
                                          onClick={() => {
                                            // An answer is what puts a waiting task back in Planned.
                                            if (
                                              card.question &&
                                              target === "planned"
                                            ) {
                                              setAnswerTarget(card);
                                              return;
                                            }
                                            void moveCardByHand(
                                              card,
                                              target,
                                            ).catch((err) =>
                                              setError(
                                                err instanceof Error
                                                  ? err.message
                                                  : "Failed to move card",
                                              ),
                                            );
                                          }}
                                        >
                                          {columnLabel(selectedProject, target)}
                                        </Menu.Item>
                                      ))}
                                  </Menu.Dropdown>
                                </Menu>
                              </Group>
                            ) : (
                              <Title order={4}>{card.title}</Title>
                            )}
                            {column === "in_progress" &&
                              card.ideaId &&
                              workerByTask.has(card.ideaId) && (
                                <WorkerActivity
                                  worker={
                                    workerByTask.get(card.ideaId) as Worker
                                  }
                                />
                              )}
                            {column === "review" && card.ideaId && (
                              <TaskReviews
                                compact
                                cardId={card.id}
                                state={card.reviewState}
                                reloadKey={`${card.updatedAt}|${loadCount}`}
                                onChanged={async () => {
                                  await loadState();
                                }}
                              />
                            )}
                            {column === "planned" &&
                              Boolean(card.reviewRounds) && (
                                <Text size="xs" c="dimmed">
                                  Review rounds: {card.reviewRounds}/
                                  {selectedProject?.maxReviewRounds ?? 3}
                                </Text>
                              )}
                            {boardCardGitHubLink(
                              card,
                              card.ideaId
                                ? ideaById.get(card.ideaId)
                                : undefined,
                            )}
                            {card.blockedBy.length > 0 && (
                              <Group
                                className="board-card-blocked"
                                justify="flex-start"
                              >
                                {blockedBadge(card.blockedBy.length)}
                              </Group>
                            )}
                            <TaskDateBadges
                              priority={card.priority}
                              dueAt={card.dueAt}
                              closesAt={card.closesAt}
                              completedAt={card.completedAt}
                              size="xs"
                            />
                            {labelBadges(card.labels, "xs")}
                            {card.question ? (
                              <Stack className="board-card-needs-input" gap={4}>
                                <Group gap={6} justify="space-between">
                                  <Badge
                                    variant="light"
                                    color="violet"
                                    size="sm"
                                    leftSection={
                                      <MessageCircleQuestion
                                        size={12}
                                        aria-hidden
                                      />
                                    }
                                  >
                                    Needs input
                                  </Badge>
                                  <Button
                                    type="button"
                                    variant="subtle"
                                    color="violet"
                                    size="compact-xs"
                                    aria-label={`Answer ${card.title}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setAnswerTarget(card);
                                    }}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    Answer
                                  </Button>
                                </Group>
                                <Text
                                  className="board-card-question"
                                  size="xs"
                                  lineClamp={4}
                                >
                                  {card.question}
                                </Text>
                              </Stack>
                            ) : card.blockedAt ? (
                              <Stack
                                className="board-card-blocked-state"
                                gap={4}
                              >
                                <Group gap={6} justify="space-between">
                                  <Badge
                                    variant="light"
                                    color="red"
                                    size="sm"
                                    leftSection={<Ban size={12} aria-hidden />}
                                  >
                                    Blocked
                                  </Badge>
                                  <Button
                                    type="button"
                                    variant="subtle"
                                    color="gray"
                                    size="compact-xs"
                                    aria-label={`Unblock ${card.title}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void unblockCard(card);
                                    }}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    Unblock
                                  </Button>
                                </Group>
                                {card.blockedReason && (
                                  <Text
                                    className="board-card-blocked-reason"
                                    size="xs"
                                    lineClamp={4}
                                  >
                                    {card.blockedReason}
                                  </Text>
                                )}
                              </Stack>
                            ) : (
                              (card.attempts ?? 0) > 0 && (
                                <Group
                                  className="board-card-attempts"
                                  justify="flex-start"
                                >
                                  <Badge
                                    variant="light"
                                    color="orange"
                                    size="sm"
                                  >
                                    {failedAttemptsLabel(card.attempts ?? 0)}
                                  </Badge>
                                </Group>
                              )
                            )}
                            {card.readinessScore !== undefined && (
                              <Group
                                className="board-card-readiness"
                                justify="flex-start"
                              >
                                <Badge
                                  variant="light"
                                  color={
                                    isCardReadinessStale(card, ideaById)
                                      ? "gray"
                                      : readinessColor(card.readinessScore)
                                  }
                                  size="sm"
                                  opacity={
                                    isCardReadinessStale(card, ideaById)
                                      ? 0.6
                                      : 1
                                  }
                                  style={{ cursor: "pointer" }}
                                  role="button"
                                  tabIndex={0}
                                  aria-label={`Show readiness history for ${card.title}`}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    if (card.ideaId) {
                                      setReadinessModal({
                                        ideaId: card.ideaId,
                                        ideaTitle: card.title,
                                      });
                                    }
                                  }}
                                  onKeyDown={(event) => {
                                    if (
                                      event.key === "Enter" ||
                                      event.key === " "
                                    ) {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      if (card.ideaId) {
                                        setReadinessModal({
                                          ideaId: card.ideaId,
                                          ideaTitle: card.title,
                                        });
                                      }
                                    }
                                  }}
                                >
                                  {card.readinessScore}/10
                                  {isCardReadinessStale(card, ideaById)
                                    ? " · stale"
                                    : ""}
                                </Badge>
                              </Group>
                            )}
                            {card.assignee && (
                              <Group
                                className="board-card-assignee"
                                justify="flex-start"
                              >
                                <Badge
                                  leftSection={
                                    <UserRound size={12} aria-hidden />
                                  }
                                  variant="light"
                                  color="grape"
                                  size="sm"
                                >
                                  {card.assignee}
                                </Badge>
                                {card.claimedAt && (
                                  <Text
                                    className="board-card-claimed-since"
                                    size="xs"
                                    c="dimmed"
                                    title={`Claimed ${formatDateTime(card.claimedAt)}`}
                                  >
                                    {formatClaimedSince(card.claimedAt)}
                                  </Text>
                                )}
                                {card.claimedAt && (
                                  <Button
                                    type="button"
                                    variant="subtle"
                                    color="red"
                                    size="compact-xs"
                                    ml="auto"
                                    aria-label={`Cancel run of ${card.title}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void cancelRun(card);
                                    }}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    Cancel run
                                  </Button>
                                )}
                              </Group>
                            )}
                            {card.branchName && (
                              <Group
                                className="board-card-branch"
                                justify="flex-start"
                              >
                                <Badge
                                  leftSection={
                                    <GitBranch size={12} aria-hidden />
                                  }
                                  variant="light"
                                  color="teal"
                                  size="sm"
                                >
                                  {card.branchName}
                                </Badge>
                              </Group>
                            )}
                            {(cardTaskId ||
                              column === "ready" ||
                              column === "done" ||
                              column === "review" ||
                              column === "pr_ready") && (
                              <Group
                                className="board-card-task-id"
                                justify="flex-end"
                              >
                                {column === "review" && card.ideaId && (
                                  <Button
                                    type="button"
                                    size="compact-xs"
                                    variant="subtle"
                                    color="green"
                                    aria-label={`Approve ${card.title}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setApproveTarget(card);
                                    }}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    Approve
                                  </Button>
                                )}
                                {(column === "review" ||
                                  column === "pr_ready") && (
                                  <Button
                                    type="button"
                                    variant="subtle"
                                    color="orange"
                                    size="compact-xs"
                                    mr="auto"
                                    leftSection={
                                      <MessageSquareReply size={12} />
                                    }
                                    aria-label={`Request changes to ${card.title}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setReworkTarget(card);
                                    }}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    Request changes
                                  </Button>
                                )}
                                {column === "ready" &&
                                  !isSimpleProject(selectedProject) && (
                                    <Button
                                      type="button"
                                      variant="subtle"
                                      color="blue"
                                      size="compact-xs"
                                      mr="auto"
                                      leftSection={
                                        <Send size={12} aria-hidden />
                                      }
                                      aria-label={`Plan ${card.title}`}
                                      disabled={planningCardIds.has(card.id)}
                                      loading={planningCardIds.has(card.id)}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        void planCard(card);
                                      }}
                                      onKeyDown={(event) =>
                                        event.stopPropagation()
                                      }
                                    >
                                      Plan
                                    </Button>
                                  )}
                                {column === "done" && (
                                  <Button
                                    type="button"
                                    variant="subtle"
                                    color="gray"
                                    size="compact-xs"
                                    mr="auto"
                                    leftSection={<Archive size={12} />}
                                    aria-label={`Archive ${card.title}`}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void archiveCard(card);
                                    }}
                                    onKeyDown={(event) =>
                                      event.stopPropagation()
                                    }
                                  >
                                    Archive
                                  </Button>
                                )}
                                {cardTaskId && (
                                  <Badge variant="light" color="gray" size="sm">
                                    {cardTaskId}
                                  </Badge>
                                )}
                              </Group>
                            )}
                          </Stack>
                        </Card>
                      );
                    })}
                  </Stack>
                </Paper>
              ))}
            </div>
          </Stack>
        )}

        {activeView === "archive" && selectedProject && (
          <ArchiveView
            rows={archivedRows}
            onOpen={(row) => {
              const card = archivedCardForRow(row);
              if (card) openCardTask(card);
            }}
            onUnarchive={async (row) => {
              const card = archivedCardForRow(row);
              if (card) await unarchiveCard(card);
            }}
          />
        )}

        {activeView === "documents" && selectedProject && (
          <Stack gap="sm">
            {projectDocuments.length === 0 && (
              <Paper
                className="empty-state inline"
                withBorder
                radius="md"
                p="md"
              >
                <Text c="dimmed">No notes in this project yet.</Text>
              </Paper>
            )}
            {projectDocuments.length > 0 && (
              <Accordion
                className="document-accordion"
                variant="separated"
                radius="md"
                multiple
                value={openNoteIds}
                onChange={setOpenNoteIds}
                chevronPosition="left"
              >
                {projectDocuments.map((document) => (
                  <Accordion.Item
                    className="item document"
                    value={document.id}
                    key={document.id}
                  >
                    <Accordion.Control>
                      <Group
                        align="center"
                        justify="space-between"
                        gap="sm"
                        wrap="nowrap"
                      >
                        <Text className="list-entry-title">
                          {document.title}
                        </Text>
                        <Badge variant="light" color="violet" size="sm">
                          {document.kind}
                        </Badge>
                      </Group>
                    </Accordion.Control>
                    <Accordion.Panel>
                      <Stack gap="md">
                        <MarkdownPreview
                          value={document.content}
                          emptyText="No note content yet."
                        />
                        <Group gap="xs">
                          <Button
                            type="button"
                            variant="light"
                            color="gray"
                            leftSection={<Pencil size={16} />}
                            onClick={() => openEditNote(document)}
                          >
                            Edit
                          </Button>
                        </Group>
                      </Stack>
                    </Accordion.Panel>
                  </Accordion.Item>
                ))}
              </Accordion>
            )}
          </Stack>
        )}
      </Workspace>

      <Modal
        opened={!!projectImport}
        onClose={() => {
          if (!projectImport?.isSubmitting) {
            setProjectImport(null);
          }
        }}
        title="Import Project"
        centered
        size="lg"
        closeOnClickOutside={!projectImport?.isSubmitting}
      >
        {projectImport && (
          <form
            className="modal-form"
            onSubmit={(event) => void submitProjectImport(event)}
          >
            <Stack gap="md">
              <FileInput
                label="Project JSON file"
                placeholder="Choose a project export"
                accept="application/json,.json"
                clearable
                disabled={projectImport.isSubmitting}
                onChange={(file) => void selectProjectImportFile(file)}
              />
              {projectImport.error && (
                <Alert color="red" variant="light">
                  {projectImport.error}
                </Alert>
              )}
              {importPreview && (
                <Stack gap="sm">
                  <Text fw={700}>
                    {importPreview.title} ({importPreview.key})
                  </Text>
                  <Group gap="xs">
                    <Badge variant="light" color="green">
                      {importPreview.tasks} tasks
                    </Badge>
                    <Badge variant="light" color="blue">
                      {importPreview.cards}{" "}
                      {importPreview.cards === 1 ? "board card" : "board cards"}
                    </Badge>
                    <Badge variant="light" color="grape">
                      {importPreview.documents}{" "}
                      {importPreview.documents === 1 ? "document" : "documents"}
                    </Badge>
                  </Group>
                  {importPreview.existingProjectArchived ? (
                    <Alert color="red" variant="light">
                      Project {importPreview.key} is archived. Restore it, or
                      delete it permanently, before importing this project.
                    </Alert>
                  ) : importPreview.existingProjectId ? (
                    <Alert color="red" variant="light">
                      This will replace all current project data for{" "}
                      {importPreview.key}. API token access to the destination
                      project will be retained.
                    </Alert>
                  ) : null}
                </Stack>
              )}
              <Group justify="flex-end">
                <Button
                  type="button"
                  variant="default"
                  disabled={projectImport.isSubmitting}
                  onClick={() => setProjectImport(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  color={replacesProject ? "red" : "teal"}
                  loading={projectImport.isSubmitting}
                  disabled={
                    !projectImport.bundle ||
                    Boolean(importPreview?.existingProjectArchived)
                  }
                  leftSection={<Upload size={16} />}
                >
                  {replacesProject ? "Replace Project" : "Import Project"}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>

      <ArchiveProjectDialog
        project={archiveProjectTarget}
        onCancel={() => setArchiveProjectTarget(null)}
        onConfirm={archiveProject}
      />

      <Modal
        opened={!!projectModal}
        onClose={() => setProjectModal(null)}
        title={projectModal?.mode === "create" ? "Add Project" : "Edit Project"}
        centered
        size="lg"
      >
        {projectModal && (
          <form
            className="modal-form"
            onSubmit={(event) => void saveProject(event)}
          >
            <Stack gap="md">
              <TextInput
                label="Project ID"
                value={projectModal.draft.key}
                onChange={(event) =>
                  updateProjectDraft({
                    key: normalizeProjectKeyInput(event.target.value),
                  })
                }
                description="1 to 3 capital letters"
                maxLength={3}
                required
              />
              <TextInput
                label="Title"
                value={projectModal.draft.title}
                onChange={(event) =>
                  updateProjectDraft({ title: event.target.value })
                }
                required
              />
              <Textarea
                label="Summary"
                value={projectModal.draft.summary}
                onChange={(event) =>
                  updateProjectDraft({ summary: event.target.value })
                }
                rows={4}
              />
              <Select
                label="Workflow"
                description={
                  projectModal.draft.workflow === "simple"
                    ? "To do, Doing and Done. New tasks are on the board at once, and workers stay out."
                    : "Ready, Planned, In progress, Review, PR ready and Done, for work that agents do."
                }
                value={projectModal.draft.workflow}
                onChange={(value) =>
                  updateProjectDraft({
                    workflow: (value ?? "agents") as ProjectWorkflow,
                  })
                }
                data={[
                  { value: "agents", label: "Agents" },
                  { value: "simple", label: "Simple" },
                ]}
                allowDeselect={false}
              />
              {projectModal.draft.workflow === "agents" && (
                <Group grow align="flex-start">
                  <NumberInput
                    label="Required approvals"
                    description="Reviewers that must approve a commit before PR ready"
                    value={projectModal.draft.requiredApprovals}
                    onChange={(value) =>
                      updateProjectDraft({
                        requiredApprovals:
                          typeof value === "number" ? value : 1,
                      })
                    }
                    min={1}
                    max={5}
                    allowDecimal={false}
                    clampBehavior="strict"
                  />
                  <NumberInput
                    label="Review rounds"
                    description="Rework verdicts in a row before a task is blocked"
                    value={projectModal.draft.maxReviewRounds}
                    onChange={(value) =>
                      updateProjectDraft({
                        maxReviewRounds: typeof value === "number" ? value : 3,
                      })
                    }
                    min={1}
                    max={10}
                    allowDecimal={false}
                    clampBehavior="strict"
                  />
                </Group>
              )}
              <Group justify="flex-end">
                {projectModal.mode === "edit" && (
                  <Button
                    type="button"
                    variant="light"
                    color="orange"
                    mr="auto"
                    leftSection={<Archive size={16} />}
                    onClick={() => {
                      const project = state.projects.find(
                        (item) => item.id === projectModal.draft.id,
                      );
                      if (project) setArchiveProjectTarget(project);
                    }}
                  >
                    Archive project
                  </Button>
                )}
                <Button
                  type="button"
                  variant="default"
                  onClick={() => setProjectModal(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" leftSection={<Save size={16} />}>
                  Save
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>

      <Modal
        opened={!!taskOverview}
        onClose={() => setTaskViewModal(null)}
        title="Task Overview"
        centered
        size="xl"
        classNames={{ body: "task-overview-modal-body" }}
      >
        {taskOverview && taskViewIdea && (
          <Stack gap="lg">
            <Stack gap="xs">
              <Badge variant="light" color="gray" w="fit-content">
                {taskOverview.taskId}
              </Badge>
              <Group align="flex-start" justify="space-between" gap="md">
                <Title order={2}>{taskOverview.title}</Title>
                {stateBadge(taskViewProject, taskOverview.status, taskViewCard)}
              </Group>
              <TaskDateBadges
                priority={taskViewIdea.priority}
                dueAt={taskViewIdea.dueAt}
                closesAt={taskViewIdea.closesAt}
                completedAt={taskViewCard?.completedAt}
              />
              {labelBadges(taskOverview.labels)}
              {isTaskViewArchived && taskViewCard?.archivedAt ? (
                <Group gap="xs">
                  <Badge
                    variant="light"
                    color="gray"
                    leftSection={<Archive size={12} aria-hidden />}
                  >
                    Archived {formatDateTime(taskViewCard.archivedAt)}
                  </Badge>
                  {githubIssueBadge(taskViewIdea)}
                  {taskViewCard && pullRequestBadge(taskViewCard)}
                </Group>
              ) : (
                <GitHubSyncPanel
                  idea={taskViewIdea}
                  status={githubStatus}
                  onSync={(action) => syncGitHubIssue(taskViewIdea.id, action)}
                />
              )}
            </Stack>

            {taskViewCard &&
              !isTaskViewArchived &&
              (!isSimpleProject(taskViewProject) ||
                hasPullRequest(taskViewCard)) && (
                <PullRequestPanel
                  key={taskViewCard.id}
                  card={taskViewCard}
                  enabled={githubStatus?.enabled ?? false}
                  onChange={async () => {
                    await loadState();
                  }}
                />
              )}

            {taskViewCard?.question && (
              <Alert
                className="overview-needs-input"
                color="violet"
                variant="light"
                title="Needs input"
                icon={<MessageCircleQuestion size={18} />}
              >
                <Stack gap="xs" align="flex-start">
                  <Text size="sm">{taskViewCard.question}</Text>
                  {!isTaskViewArchived && (
                    <Button
                      type="button"
                      size="xs"
                      variant="light"
                      color="violet"
                      onClick={() => setAnswerTarget(taskViewCard)}
                    >
                      Answer
                    </Button>
                  )}
                </Stack>
              </Alert>
            )}
            {taskViewCard?.blockedAt && !taskViewCard.question && (
              <Alert
                className="overview-blocked"
                color="red"
                variant="light"
                title="Blocked"
                icon={<Ban size={18} />}
              >
                <Stack gap="xs" align="flex-start">
                  {taskViewCard.blockedReason && (
                    <Text size="sm">{taskViewCard.blockedReason}</Text>
                  )}
                  {!isTaskViewArchived && (
                    <Button
                      type="button"
                      size="xs"
                      variant="light"
                      color="red"
                      onClick={() => void unblockCard(taskViewCard)}
                    >
                      Unblock
                    </Button>
                  )}
                </Stack>
              </Alert>
            )}
            {taskViewCard?.claimedAt && taskViewCard.assignee && (
              <Group
                className="overview-claim"
                gap="sm"
                justify="space-between"
              >
                <Text size="sm" c="dimmed">
                  Claimed by {taskViewCard.assignee}{" "}
                  {formatClaimedSince(taskViewCard.claimedAt)}
                  {taskViewCard.claimExpiresAt
                    ? `, held until ${formatDateTime(taskViewCard.claimExpiresAt)}`
                    : ""}
                </Text>
                <Button
                  type="button"
                  size="xs"
                  variant="light"
                  color="red"
                  onClick={() => void cancelRun(taskViewCard)}
                >
                  Cancel run
                </Button>
              </Group>
            )}

            <Paper className="overview-section" withBorder radius="md" p="md">
              <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                Description
              </Text>
              <div className="overview-markdown">
                <MarkdownText>
                  {taskViewCard?.details?.trim() || taskOverview.description}
                </MarkdownText>
              </div>
            </Paper>

            <Paper className="overview-section" withBorder radius="md" p="md">
              <Group align="center" justify="space-between" mb="xs">
                <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                  Acceptance Criteria
                </Text>
                <Badge variant="light" color="gray">
                  {taskOverview.acceptanceCriteria.length}
                </Badge>
              </Group>
              {taskOverview.acceptanceCriteria.length > 0 ? (
                <ul className="overview-criteria-list">
                  {taskOverview.acceptanceCriteria.map((criterion) => (
                    <li key={criterion}>
                      <InlineMarkdown>{criterion}</InlineMarkdown>
                    </li>
                  ))}
                </ul>
              ) : (
                <Text c="dimmed">No acceptance criteria yet.</Text>
              )}
            </Paper>

            {(taskViewRepositoryPath || taskViewRepositoryRemote) && (
              <Paper
                className="overview-section overview-repository"
                withBorder
                radius="md"
                p="md"
              >
                <Text size="xs" fw={700} tt="uppercase" c="dimmed" mb="xs">
                  Repository
                </Text>
                <Stack gap="xs">
                  {taskViewRepositoryPath && (
                    <CopyableCode
                      value={taskViewRepositoryPath}
                      label="local path"
                      variant="inline"
                    />
                  )}
                  {taskViewRepositoryRemote && (
                    <Group gap="xs" wrap="wrap">
                      <CopyableCode
                        value={taskViewRepositoryRemote}
                        label="remote URL"
                        variant="inline"
                      />
                      {taskViewRepositoryLink && (
                        <GitHubRepositoryBadge link={taskViewRepositoryLink} />
                      )}
                    </Group>
                  )}
                </Stack>
              </Paper>
            )}
            {taskViewCard &&
              ((!isTaskViewArchived && !isSimpleProject(taskViewProject)) ||
                taskViewCard.suggestedPrTitle ||
                taskViewCard.suggestedPrBody) && (
                <SuggestedPullRequest
                  key={taskViewCard.id}
                  card={taskViewCard}
                  editable={!isTaskViewArchived}
                  onChange={async () => {
                    await loadState();
                  }}
                />
              )}

            {(taskViewBlockedBy.length > 0 || taskViewBlocks.length > 0) && (
              <Paper className="overview-section" withBorder radius="md" p="md">
                <Text size="xs" fw={700} tt="uppercase" c="dimmed" mb="xs">
                  Dependencies
                </Text>
                <Stack gap="sm">
                  {taskViewBlockedBy.length > 0 && (
                    <Stack gap={4}>
                      <Text size="sm" fw={600}>
                        Depends on
                      </Text>
                      {taskViewBlockedBy.map((link) => (
                        <Group key={link.id} gap="xs">
                          <Badge variant="light" color="gray" size="sm">
                            {link.taskId}
                          </Badge>
                          <Text size="sm">{link.title}</Text>
                          <Badge
                            variant="light"
                            color={link.isBlocking ? "orange" : "green"}
                            size="sm"
                          >
                            {link.isBlocking ? "open" : link.status}
                          </Badge>
                        </Group>
                      ))}
                    </Stack>
                  )}
                  {taskViewBlocks.length > 0 && (
                    <Stack gap={4}>
                      <Text size="sm" fw={600}>
                        Blocks
                      </Text>
                      {taskViewBlocks.map((link) => (
                        <Group key={link.id} gap="xs">
                          <Badge variant="light" color="gray" size="sm">
                            {link.taskId}
                          </Badge>
                          <Text size="sm">{link.title}</Text>
                        </Group>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Paper>
            )}

            {/* A runner reports after moving the card, so what the workers do reloads too,
                and so does every board load. */}
            {!isSimpleProject(taskViewProject) && (
              <TaskReviews
                cardId={taskViewCard?.id ?? taskViewIdea.id}
                reloadKey={`${taskViewCard?.updatedAt}|${loadCount}`}
                onChanged={async () => {
                  await loadState();
                }}
              />
            )}
            <TaskRuns
              ideaId={taskViewIdea.id}
              reloadKey={`${taskViewCard?.updatedAt}|${workerActivitySignature(workers)}|${loadCount}`}
            />

            <TaskHistory
              reviewRounds={taskViewCard?.reviewRounds}
              maxReviewRounds={
                state.projects.find(
                  (project) => project.id === taskViewIdea.projectId,
                )?.maxReviewRounds
              }
              ideaId={taskViewIdea.id}
              reloadKey={`${taskViewCard?.updatedAt}|${workerActivitySignature(workers)}`}
            />

            {isTaskViewArchived && taskViewCard ? (
              <Group justify="flex-end">
                <Button
                  type="button"
                  variant="default"
                  onClick={() => setTaskViewModal(null)}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  variant="light"
                  leftSection={<ArchiveRestore size={16} />}
                  onClick={() => {
                    setTaskViewModal(null);
                    void unarchiveCard(taskViewCard);
                  }}
                >
                  Unarchive
                </Button>
              </Group>
            ) : (
              <Group justify="flex-end">
                <Button
                  type="button"
                  variant="subtle"
                  color="red"
                  mr="auto"
                  leftSection={<Trash2 size={16} />}
                  onClick={() => {
                    const view = taskViewModal;
                    requestDeleteTask(taskViewIdea, () =>
                      setTaskViewModal(view),
                    );
                  }}
                >
                  Delete
                </Button>
                <Button
                  type="button"
                  variant="default"
                  onClick={() => setTaskViewModal(null)}
                >
                  Close
                </Button>
                {taskViewCard?.column === "review" && (
                  <Button
                    color="green"
                    variant="light"
                    onClick={() => setApproveTarget(taskViewCard)}
                  >
                    Approve
                  </Button>
                )}
                {(taskViewCard?.column === "review" ||
                  taskViewCard?.column === "pr_ready") && (
                  <Button
                    type="button"
                    variant="light"
                    color="orange"
                    leftSection={<MessageSquareReply size={16} />}
                    onClick={() => setReworkTarget(taskViewCard)}
                  >
                    Request changes
                  </Button>
                )}
                {taskViewCard?.column === "ready" &&
                  !isSimpleProject(taskViewProject) && (
                    <Button
                      type="button"
                      variant="light"
                      leftSection={<Send size={16} aria-hidden />}
                      aria-label={`Plan ${taskViewCard.title}`}
                      disabled={planningCardIds.has(taskViewCard.id)}
                      onClick={() => {
                        // The notice and a conflict show on the board.
                        setTaskViewModal(null);
                        void planCard(taskViewCard);
                      }}
                    >
                      Plan
                    </Button>
                  )}
                <Button
                  type="button"
                  variant="light"
                  leftSection={<Pencil size={16} />}
                  onClick={() => {
                    setTaskViewModal(null);
                    openEditTask(taskViewIdea);
                  }}
                >
                  Edit Task
                </Button>
              </Group>
            )}
          </Stack>
        )}
      </Modal>

      <AnswerDialog
        card={answerTarget}
        onClose={() => setAnswerTarget(null)}
        onSubmit={answerQuestion}
      />
      <ApproveDialog
        card={approveTarget}
        onClose={() => setApproveTarget(null)}
        onSubmit={approveReview}
      />
      <ReworkDialog
        card={reworkTarget}
        onClose={() => setReworkTarget(null)}
        onSubmit={requestRework}
      />

      <Modal
        opened={!!readinessModal}
        onClose={() => setReadinessModal(null)}
        title={
          readinessModal
            ? `Rating History — ${readinessModal.ideaTitle}`
            : "Rating History"
        }
        centered
        size="lg"
      >
        {readinessError && <Text c="red">{readinessError}</Text>}
        {!readinessError && readinessEvents === null && (
          <Text c="dimmed">Loading…</Text>
        )}
        {!readinessError &&
          readinessEvents !== null &&
          readinessEvents.length === 0 && (
            <Text c="dimmed">No ratings yet.</Text>
          )}
        {!readinessError &&
          readinessEvents !== null &&
          readinessEvents.length > 0 && (
            <Stack gap="sm">
              {readinessEvents.map((event, index) => {
                const latest = index === 0;
                const ratedIdea = readinessModal
                  ? ideaById.get(readinessModal.ideaId)
                  : undefined;
                const stale =
                  latest &&
                  ratedIdea !== undefined &&
                  isReadinessStale(ratedIdea);
                return (
                  <Paper
                    key={event.id}
                    withBorder
                    radius="md"
                    p="md"
                    style={
                      latest
                        ? { borderColor: "var(--mantine-color-blue-5)" }
                        : undefined
                    }
                  >
                    <Group align="center" justify="space-between" mb={4}>
                      <Badge
                        variant="light"
                        color={stale ? "gray" : readinessColor(event.score)}
                        opacity={stale ? 0.6 : 1}
                      >
                        {event.score}/10{stale ? " · stale" : ""}
                      </Badge>
                      <Text size="xs" c="dimmed">
                        {latest ? "Latest · " : ""}
                        {new Date(event.createdAt).toLocaleString()}
                      </Text>
                    </Group>
                    <Text className="overview-text">{event.reason}</Text>
                  </Paper>
                );
              })}
            </Stack>
          )}
      </Modal>

      <Modal
        opened={!!taskModal}
        onClose={closeTaskModal}
        title={
          taskModal?.mode === "create"
            ? "Add Task"
            : `Edit Task${hasTaskModalChanges() ? " *" : ""}`
        }
        centered
        size="xl"
        fullScreen={taskModal?.isFullscreen ?? false}
        overlayProps={{ opacity: 0.5, color: "var(--app-sidebar-bg)" }}
        classNames={{
          header: "task-modal-header",
          body: "task-modal-body",
          title: "task-modal-title",
        }}
      >
        {taskModal && (
          <form
            className="modal-form"
            onSubmit={(event) => void saveTaskWithoutClose(event)}
          >
            <Stack gap="md">
              <Group justify="space-between">
                <Group gap="xs">
                  {taskModal.mode === "edit" && (
                    <Badge
                      variant="light"
                      color={hasTaskModalChanges() ? "yellow" : "teal"}
                    >
                      {hasTaskModalChanges() ? "Modified" : "Saved"}
                    </Badge>
                  )}
                  {taskModal.mode === "edit" && taskModal.draft.taskId && (
                    <Badge variant="light" color="gray">
                      {taskModal.draft.taskId}
                    </Badge>
                  )}
                </Group>
                <Group gap="xs">
                  {taskModalNavigation && taskModalNavigation.total > 1 && (
                    <Group className="task-modal-nav" gap={4}>
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size="md"
                        onClick={() => navigateToAdjacentTask(-1)}
                        title="Previous task (Left arrow)"
                        aria-label="Previous task"
                      >
                        <ChevronLeft size={16} />
                      </ActionIcon>
                      <Text size="xs" c="dimmed">
                        {taskModalNavigation.index + 1} /{" "}
                        {taskModalNavigation.total}
                      </Text>
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        size="md"
                        onClick={() => navigateToAdjacentTask(1)}
                        title="Next task (Right arrow)"
                        aria-label="Next task"
                      >
                        <ChevronRight size={16} />
                      </ActionIcon>
                    </Group>
                  )}
                  {taskModal.mode === "edit" && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      size="md"
                      onClick={() =>
                        setTaskModal((current) =>
                          current
                            ? {
                                ...current,
                                isFullscreen: !current.isFullscreen,
                              }
                            : current,
                        )
                      }
                      title={
                        taskModal.isFullscreen
                          ? "Exit fullscreen"
                          : "Toggle fullscreen"
                      }
                      aria-label={
                        taskModal.isFullscreen
                          ? "Exit fullscreen"
                          : "Toggle fullscreen"
                      }
                    >
                      <Fullscreen size={16} />
                    </ActionIcon>
                  )}
                </Group>
              </Group>
              <Divider my="xs" />
              <TextInput
                label="Title"
                value={taskModal.draft.title}
                onChange={(event) =>
                  updateTaskDraft({ title: event.target.value })
                }
                required
                size="lg"
              />
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <Select
                  label="Status"
                  value={taskModal.draft.status}
                  onChange={(value) =>
                    updateTaskDraft({ status: (value ?? "idea") as IdeaStatus })
                  }
                  data={statusOptions(selectedProject, ideaStatuses)}
                  allowDeselect={false}
                />
                <TagsInput
                  label="Labels"
                  value={taskModal.draft.labels}
                  onChange={(labels) => updateTaskDraft({ labels })}
                  data={taskModalLabelOptions}
                  placeholder="Select or type labels"
                  clearable
                  splitChars={[","]}
                />
              </SimpleGrid>
              <TaskDateFields
                draft={taskModal.draft}
                onChange={updateTaskDraft}
              />
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                <TextInput
                  label="Repository Local Path"
                  value={taskModal.draft.repositoryLocalPath}
                  onChange={(event) =>
                    updateTaskDraft({ repositoryLocalPath: event.target.value })
                  }
                  placeholder="/workspace/vibepod-cli"
                />
                <TextInput
                  label="Repository Remote URL"
                  value={taskModal.draft.repositoryRemoteUrl}
                  onChange={(event) =>
                    updateTaskDraft({ repositoryRemoteUrl: event.target.value })
                  }
                  placeholder="git@github.com:owner/repo.git"
                />
                <TextInput
                  label="Assignee"
                  description="Who holds this task; agents name themselves here."
                  value={taskModal.draft.assignee}
                  onChange={(event) =>
                    updateTaskDraft({ assignee: event.target.value })
                  }
                  placeholder="Claude::Subagent101::Worktree12"
                />
              </SimpleGrid>
              <TextInput
                label="GitHub Issue URL"
                description="Links the task to an issue. Leave empty to unlink."
                value={taskModal.draft.githubIssueUrl}
                onChange={(event) =>
                  updateTaskDraft({ githubIssueUrl: event.target.value })
                }
                placeholder="https://github.com/owner/repo/issues/123"
              />
              <MultiSelect
                label="Depends on"
                description="Tasks that must be done before this one. Options that would create a cycle are hidden."
                placeholder={
                  taskDependencyOptions.length > 0
                    ? "Select blocking tasks"
                    : "No other tasks in this project yet"
                }
                value={taskModal.draft.dependsOn}
                onChange={(dependsOn) => updateTaskDraft({ dependsOn })}
                data={taskDependencyOptions}
                disabled={taskDependencyOptions.length === 0}
                searchable
                clearable
              />
              <MarkdownField
                label="Description"
                mode={descriptionMode}
                onModeChange={setDescriptionMode}
                preview={
                  <MarkdownPreview
                    value={taskModal.draft.description}
                    emptyText="No description yet."
                  />
                }
              >
                <Textarea
                  aria-label="Description"
                  value={taskModal.draft.description}
                  onChange={(event) =>
                    updateTaskDraft({ description: event.target.value })
                  }
                  classNames={{ input: "task-description-input" }}
                  rows={7}
                />
              </MarkdownField>
              <MarkdownField
                label="Acceptance Criteria"
                mode={criteriaMode}
                onModeChange={setCriteriaMode}
                preview={
                  <CriteriaPreview
                    value={taskModal.draft.acceptanceCriteria}
                    emptyText="No acceptance criteria yet."
                  />
                }
              >
                <Textarea
                  aria-label="Acceptance Criteria"
                  value={taskModal.draft.acceptanceCriteria}
                  onChange={(event) =>
                    updateTaskDraft({ acceptanceCriteria: event.target.value })
                  }
                  classNames={{ input: "task-criteria-input" }}
                  rows={7}
                  autosize
                  minRows={7}
                />
              </MarkdownField>
              <Group justify="flex-end" gap="sm">
                {taskModal.mode === "edit" &&
                  taskModal.draft.id &&
                  ideaById.has(taskModal.draft.id) && (
                    <Button
                      type="button"
                      variant="subtle"
                      color="red"
                      mr="auto"
                      leftSection={<Trash2 size={16} />}
                      onClick={() => {
                        const editing = taskModal;
                        requestDeleteTask(
                          ideaById.get(editing.draft.id as string) as Idea,
                          () => setTaskModal(editing),
                        );
                      }}
                    >
                      Delete
                    </Button>
                  )}
                <Button
                  type="button"
                  variant="default"
                  onClick={closeTaskModal}
                >
                  Close
                </Button>
                <Button type="submit" leftSection={<Save size={16} />}>
                  Save
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>

      <DeleteTaskDialog
        target={deleteTarget}
        onCancel={cancelDeleteTask}
        onConfirm={confirmDeleteTask}
      />
      <ArchiveDoneDialog
        target={archiveDoneTarget}
        onCancel={() => setArchiveDoneTarget(null)}
        onConfirm={confirmArchiveDone}
      />
      <PlanReadyDialog
        target={planReadyTarget}
        onCancel={() => setPlanReadyTarget(null)}
        onConfirm={confirmPlanReady}
      />

      <Modal
        opened={!!noteModal}
        onClose={() => setNoteModal(null)}
        title={noteModal?.mode === "create" ? "Add Note" : "Edit Note"}
        centered
        size="lg"
      >
        {noteModal && (
          <form
            className="modal-form"
            onSubmit={(event) => void saveNote(event)}
          >
            <Stack gap="md">
              <TextInput
                label="Title"
                value={noteModal.draft.title}
                onChange={(event) =>
                  updateNoteDraft({ title: event.target.value })
                }
                required
              />
              <Select
                label="Kind"
                value={noteModal.draft.kind}
                onChange={(value) =>
                  updateNoteDraft({ kind: (value ?? "notes") as DocumentKind })
                }
                data={documentKinds.map((kind) => ({
                  value: kind,
                  label: kind,
                }))}
              />
              <Select
                label="Linked Task"
                value={noteModal.draft.linkedIdeaId}
                onChange={(value) =>
                  updateNoteDraft({ linkedIdeaId: value ?? "" })
                }
                data={[
                  { value: "", label: "None" },
                  ...projectIdeas.map((idea) => ({
                    value: idea.id,
                    label: idea.title,
                  })),
                ]}
              />
              <Textarea
                label="Content"
                value={noteModal.draft.content}
                onChange={(event) =>
                  updateNoteDraft({ content: event.target.value })
                }
                rows={12}
              />
              <Group justify="flex-end">
                <Button
                  type="button"
                  variant="default"
                  onClick={() => setNoteModal(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" leftSection={<Save size={16} />}>
                  Save
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>

      {isAdmin && (
        <UsersDialog
          opened={isUsersOpen}
          onClose={() => setIsUsersOpen(false)}
          projects={[...state.projects, ...archivedProjects]}
        />
      )}

      <Modal
        opened={isPasswordDialogOpen}
        onClose={() => setIsPasswordDialogOpen(false)}
        title="Change Password"
        centered
        size="sm"
      >
        <PasswordChangeForm onChanged={finishPasswordChange} />
      </Modal>

      <Modal
        opened={isTokenManagerOpen}
        onClose={() => setIsTokenManagerOpen(false)}
        title="API Tokens"
        centered
        size="xl"
      >
        <Stack gap="lg">
          {createdToken && (
            <Paper className="token-created" withBorder radius="md" p="md">
              <Stack gap="sm">
                <Group align="center" justify="space-between">
                  <Title order={3}>{createdToken.name}</Title>
                  <Badge variant="light" color="green">
                    New Token
                  </Badge>
                </Group>
                <TokenProjects projects={createdToken.projects} />
                <TokenPermissionsSummary
                  areas={permissionAreas}
                  projects={createdToken.projects}
                />
                <CopyableCode
                  value={createdToken.token}
                  label="token"
                  variant="block"
                />
                <Stack className="token-config" gap="md">
                  {integrationExamplesForToken(createdToken.token).map(
                    (example) => (
                      <Paper
                        className="integration-example"
                        withBorder
                        radius="md"
                        p="md"
                        key={example.id}
                      >
                        <Stack gap="sm">
                          <Title order={4}>{example.name}</Title>
                          {example.command && (
                            <CopyableCode
                              value={example.command}
                              label={`${example.name} command`}
                            />
                          )}
                          <Text size="sm" fw={700}>
                            {example.configLabel}
                          </Text>
                          <CopyableCode
                            value={example.config}
                            label={`${example.name} config`}
                          />
                        </Stack>
                      </Paper>
                    ),
                  )}
                </Stack>
              </Stack>
            </Paper>
          )}

          <Paper withBorder radius="md" p="md">
            <form
              className="modal-form"
              onSubmit={(event) => void createToken(event)}
            >
              <Stack gap="md">
                <Title order={3}>Create Token</Title>
                <TextInput
                  label="Token Name"
                  value={tokenDraft.name}
                  onChange={(event) =>
                    setTokenDraft((current) => ({
                      ...current,
                      name: event.currentTarget.value,
                    }))
                  }
                  required
                />
                <TokenAccessFields
                  areas={permissionAreas}
                  projectOptions={projectOptions}
                  draft={tokenDraft.access}
                  onChange={(access) =>
                    setTokenDraft((current) => ({ ...current, access }))
                  }
                />
                <Group justify="flex-end">
                  <Button type="submit" leftSection={<KeyRound size={16} />}>
                    Create Token
                  </Button>
                </Group>
              </Stack>
            </form>
          </Paper>

          <Stack className="token-list" gap="sm">
            {tokens.length === 0 && (
              <Paper
                className="empty-state inline"
                withBorder
                radius="md"
                p="md"
              >
                <Text c="dimmed">No API tokens yet.</Text>
              </Paper>
            )}
            {tokens.map((token) => (
              <Paper withBorder radius="md" p="md" key={token.id}>
                <Group align="flex-start" justify="space-between" gap="md">
                  <Box>
                    <Group gap="xs">
                      <Title order={3}>{token.name}</Title>
                      {token.revokedAt && (
                        <Badge variant="light" color="red">
                          Revoked
                        </Badge>
                      )}
                      {/* Only the admin lists other people's tokens. */}
                      {isAdmin && token.owner && (
                        <Badge variant="light" color="grape">
                          User {token.owner}
                        </Badge>
                      )}
                    </Group>
                    <Box mt="xs">
                      <TokenProjects projects={token.projects} />
                    </Box>
                    <Box mt="xs">
                      <TokenPermissionsSummary
                        areas={permissionAreas}
                        projects={token.projects}
                      />
                    </Box>
                    <Text c="dimmed" size="sm" mt="xs">
                      Created {formatDateTime(token.createdAt)}
                      {token.lastUsedAt
                        ? `, last used ${formatDateTime(token.lastUsedAt)}`
                        : ""}
                    </Text>
                  </Box>
                  <Group gap="xs" wrap="nowrap">
                    {!token.revokedAt && (
                      <Button
                        type="button"
                        variant="default"
                        // A draft made before the areas are known would hold no
                        // levels, and saving it would wipe the token's permissions.
                        disabled={permissionAreas.length === 0}
                        onClick={() =>
                          setTokenAccessEdit({
                            tokenId: token.id,
                            access: accessDraftFor(
                              permissionAreas,
                              token.projects,
                            ),
                          })
                        }
                      >
                        Edit access
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="light"
                      color="red"
                      disabled={!!token.revokedAt}
                      onClick={() => void revokeToken(token.id)}
                    >
                      Revoke
                    </Button>
                  </Group>
                </Group>
                {tokenAccessEdit?.tokenId === token.id && (
                  <Stack
                    role="group"
                    aria-label={`Access of ${token.name}`}
                    gap="md"
                    mt="md"
                  >
                    <TokenAccessFields
                      areas={permissionAreas}
                      // An archived project is not offered for new tokens, but stays
                      // listed on a token that has it.
                      projectOptions={[
                        ...projectOptions,
                        ...token.projects
                          .filter(
                            (project) =>
                              !projectOptions.some(
                                (option) => option.value === project.id,
                              ),
                          )
                          .map((project) => ({
                            value: project.id,
                            label: `${project.key} - ${project.title}`,
                          })),
                      ]}
                      draft={tokenAccessEdit.access}
                      onChange={(access) =>
                        setTokenAccessEdit({ tokenId: token.id, access })
                      }
                    />
                    <Group justify="flex-end" gap="xs">
                      <Button
                        type="button"
                        variant="default"
                        onClick={() => setTokenAccessEdit(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          tokenAccessEdit.access.projectIds.length === 0
                        }
                        onClick={() => void saveTokenAccess()}
                      >
                        Save access
                      </Button>
                    </Group>
                  </Stack>
                )}
              </Paper>
            ))}
          </Stack>
        </Stack>
      </Modal>

      <Modal
        opened={isMcpGuideOpen}
        onClose={() => setIsMcpGuideOpen(false)}
        title="MCP Integration Guide"
        centered
        size="xl"
      >
        <Stack gap="lg">
          <Text c="dimmed">
            Connect running agent containers to vibepod-board over Streamable
            HTTP.
          </Text>
          <Group gap="lg">
            <Anchor href="/docs" target="_blank" rel="noreferrer">
              <Group gap={6}>
                <ExternalLink size={16} />
                REST API reference
              </Group>
            </Anchor>
            <Anchor href="/mcp-docs" target="_blank" rel="noreferrer">
              <Group gap={6}>
                <ExternalLink size={16} />
                MCP tool reference
              </Group>
            </Anchor>
          </Group>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
            {endpointOptions.map((endpoint) => (
              <Paper
                className="endpoint"
                withBorder
                radius="md"
                p="md"
                key={endpoint.url}
              >
                <Stack gap="xs">
                  <Title order={3}>{endpoint.label}</Title>
                  <CopyableCode
                    value={endpoint.url}
                    label={`${endpoint.label} URL`}
                    variant="inline"
                  />
                  <Text c="dimmed">{endpoint.description}</Text>
                </Stack>
              </Paper>
            ))}
          </SimpleGrid>

          <Stack gap="md">
            {[...integrationExamples, ...oauthExamples].map((example) => (
              <Paper
                className="integration-example"
                withBorder
                radius="md"
                p="md"
                key={example.id}
              >
                <Stack gap="sm">
                  <Group align="flex-start" justify="space-between">
                    <Box>
                      <Title order={3}>{example.name}</Title>
                      <Text c="dimmed">{example.description}</Text>
                    </Box>
                    <Anchor
                      href={example.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Group gap={6}>
                        <ExternalLink size={16} />
                        Docs
                      </Group>
                    </Anchor>
                  </Group>
                  {example.command && (
                    <>
                      <Title order={4}>Command</Title>
                      <CopyableCode
                        value={example.command}
                        label={`${example.name} command`}
                      />
                    </>
                  )}
                  <Title order={4}>{example.configLabel}</Title>
                  <CopyableCode
                    value={example.config}
                    label={`${example.name} config`}
                  />
                  <Text className="verify" c="dimmed">
                    {example.verify}
                  </Text>
                </Stack>
              </Paper>
            ))}
          </Stack>
        </Stack>
      </Modal>
    </main>
  );
};

export const AppShell = () => (
  <MantineProvider defaultColorScheme="light" theme={appTheme}>
    <App />
  </MantineProvider>
);

const currentUrl = () => `${window.location.pathname}${window.location.search}`;

/** The page of the plan the open task was opened from, kept in its history entry. */
const cameFrom = (): PlanView | undefined => {
  const from = (window.history.state as { from?: unknown } | null)?.from;
  return typeof from === "string" && isPlanView(from) ? from : undefined;
};

/** The page of a project or of a project list. The plan brings a page of its own. */
const Workspace = ({
  isShown,
  children,
}: {
  isShown: boolean;
  children: ReactNode;
}) => (isShown ? <section className="workspace">{children}</section> : null);

const countCards = (columns: BoardColumns) =>
  boardColumns.reduce(
    (total, column) => total + (columns[column]?.length ?? 0),
    0,
  );

const filterColumnsByProject = (
  columns: BoardColumns,
  projectId: string,
): BoardColumns => {
  const filtered: BoardColumns = {
    ready: [],
    planned: [],
    in_progress: [],
    review: [],
    pr_ready: [],
    done: [],
  };
  for (const column of boardColumns) {
    filtered[column] = (columns[column] ?? []).filter(
      (card) => card.projectId === projectId,
    );
  }
  return filtered;
};

const projectCounts = (projectId: string, state: AppState) => {
  const columns = filterColumnsByProject(state.columns, projectId);
  // Archived tasks are left out, matching the project's task list.
  const archivedIdeaIds = new Set(
    state.archivedCards.flatMap((card) =>
      card.projectId === projectId && card.ideaId ? [card.ideaId] : [],
    ),
  );
  return {
    tasks: state.ideas.filter(
      (idea) => idea.projectId === projectId && !archivedIdeaIds.has(idea.id),
    ).length,
    cards: countCards(columns),
    notes: state.documents.filter(
      (document) => document.projectId === projectId,
    ).length,
  };
};

const normalizeProjectKeyInput = (value: string) =>
  value
    .toUpperCase()
    .replace(/[^A-Z]/g, "")
    .slice(0, 3);

const TokenProjects = ({ projects }: { projects: ApiTokenProject[] }) => (
  <Stack gap={4}>
    <Text size="xs" fw={700} tt="uppercase" c="dimmed">
      Projects
    </Text>
    <Group gap={6}>
      {projects.length > 0 ? (
        projects.map((project) => (
          <Badge key={project.id} variant="light" color="gray" tt="none">
            {formatTokenProjectLabel(project)}
          </Badge>
        ))
      ) : (
        <Badge variant="light" color="orange" tt="none">
          No projects
        </Badge>
      )}
    </Group>
  </Stack>
);

const statusColors: Record<IdeaStatus, string> = {
  idea: "gray",
  refining: "yellow",
  ready: "green",
  denied: "red",
};

const statusBadge = (status: IdeaStatus, size: "sm" | "md" = "md") => (
  <Badge
    variant="light"
    color={statusColors[status]}
    size={size}
    tt="capitalize"
  >
    {status}
  </Badge>
);

/** How far a task is: its column in a simple project, which knows no refinement. */
const stateBadge = (
  project: Project | null | undefined,
  status: IdeaStatus,
  card: BoardCard | null | undefined,
  size: "sm" | "md" = "md",
) =>
  isSimpleProject(project) && card ? (
    <Badge variant="light" color="gray" size={size}>
      {columnLabel(project, card.column)}
    </Badge>
  ) : (
    statusBadge(status, size)
  );

const labelBadges = (labels: string[], size: "xs" | "sm" = "sm"): ReactNode =>
  labels.length > 0 ? (
    <Group gap={6}>
      {labels.map((label) => (
        <Badge
          className="label-badge"
          key={label}
          variant="outline"
          color="gray"
          size={size}
        >
          {label}
        </Badge>
      ))}
    </Group>
  ) : null;

const githubIssueBadge = (idea: Idea, size: "xs" | "sm" = "sm"): ReactNode => {
  const link = issueLinkForIdea(idea);
  return link ? <GitHubIssueBadge link={link} size={size} /> : null;
};

const pullRequestBadge = (
  card: BoardCard,
  size: "xs" | "sm" = "sm",
): ReactNode => <PullRequestBadge card={card} size={size} />;

const hasPullRequest = (card: BoardCard): boolean =>
  Boolean(card.githubPrUrl) &&
  card.githubPrNumber !== undefined &&
  card.githubPrNumber !== null;

/**
 * The one GitHub link a board card shows: the linked PR while the card is in PR ready,
 * otherwise the linked issue, then the card's own repository.
 * Cards show neither the local path nor a non-GitHub remote; the task view has both.
 */
const boardCardGitHubLink = (
  card: BoardCard,
  idea: Idea | undefined,
): ReactNode => {
  if (card.column === "pr_ready" && hasPullRequest(card)) {
    return pullRequestBadge(card, "xs");
  }
  const issue = idea ? issueLinkForIdea(idea) : null;
  if (issue) {
    return <GitHubIssueBadge link={issue} size="xs" />;
  }
  // Outside PR ready a linked PR is history, such as after a rework; the card's own
  // remote decides, and a remote cleared on the card shows no link.
  const repository = githubRepositoryLink(card.repositoryRemoteUrl);
  return repository ? (
    <GitHubRepositoryBadge link={repository} size="xs" />
  ) : null;
};

const blockedBadge = (blockedByCount: number): ReactNode => (
  <Badge
    variant="light"
    color="orange"
    size="sm"
    leftSection={<Lock size={12} aria-hidden />}
  >
    Blocked by {blockedByCount}
  </Badge>
);

const viewTitle = (activeView: ActiveView, project: Project | undefined) => {
  if (activeView === "projects") {
    return "Projects";
  }
  if (activeView === "archivedProjects") {
    return "Archived Projects";
  }
  if (!project) {
    return "Select a Project";
  }
  if (activeView === "ideas") {
    return `${project.title} Tasks`;
  }
  if (activeView === "board") {
    return "Kanban Board";
  }
  if (activeView === "archive") {
    return `${project.title} Archive`;
  }
  return `${project.title} Notes`;
};

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(<AppShell />);
}
