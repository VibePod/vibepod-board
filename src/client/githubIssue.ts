import type { Idea } from "../shared/types.js";

export type GitHubStatus = {
  enabled: boolean;
  defaultRepository?: string;
};

export type GitHubIssueLink = {
  url: string;
  number: number;
  repository?: string;
  state?: "open" | "closed";
};

/** The issue a task links to, or null when it has none. */
export const issueLinkForIdea = (
  idea: Pick<
    Idea,
    | "githubIssueUrl"
    | "githubIssueNumber"
    | "githubRepository"
    | "githubIssueState"
  >,
): GitHubIssueLink | null =>
  idea.githubIssueUrl && idea.githubIssueNumber
    ? {
        url: idea.githubIssueUrl,
        number: idea.githubIssueNumber,
        repository: idea.githubRepository,
        state: idea.githubIssueState,
      }
    : null;

const TRUSTED_ISSUE_AUTHORS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

/**
 * Why a task's issue text may not come from the team: its author isn't an owner, member
 * or collaborator, or the board hasn't read the author from GitHub yet. Null otherwise.
 * Agents can't mark such a task Ready; a person has to.
 */
export const outsideIssueAuthor = (
  idea: Pick<
    Idea,
    "githubIssueUrl" | "githubIssueAuthor" | "githubIssueAuthorAssociation"
  >,
): string | null => {
  const association = idea.githubIssueAuthorAssociation;
  if (
    !idea.githubIssueUrl ||
    !association ||
    TRUSTED_ISSUE_AUTHORS.has(association)
  ) {
    return null;
  }
  if (association === "UNVERIFIED") {
    return "Issue author not checked yet: Pull reads it from GitHub";
  }
  const who = idea.githubIssueAuthor ?? "Someone";
  return `Issue by ${who} (${association.toLowerCase().replaceAll("_", " ")}), not a maintainer`;
};

/** A pushed task that changed on GitHub since must be pulled before the next push. */
export const isStaleSyncError = (message: string) =>
  message.includes("pull first");

export const formatSyncedAgo = (syncedAt: string, now = Date.now()): string => {
  const seconds = Math.max(0, Math.round((now - Date.parse(syncedAt)) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
};
