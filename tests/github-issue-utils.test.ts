import { describe, expect, it } from "vitest";

import {
  formatSyncedAgo,
  isStaleSyncError,
  issueLinkForIdea,
  outsideIssueAuthor,
} from "../src/client/githubIssue.js";

describe("GitHub issue helpers", () => {
  it("builds a link only for linked tasks", () => {
    expect(issueLinkForIdea({})).toBeNull();
    expect(
      issueLinkForIdea({
        githubIssueUrl: "https://github.com/o/r/issues/4",
        githubIssueNumber: 4,
        githubRepository: "o/r",
        githubIssueState: "closed",
      }),
    ).toEqual({
      url: "https://github.com/o/r/issues/4",
      number: 4,
      repository: "o/r",
      state: "closed",
    });
  });

  it("formats the time since the last sync", () => {
    const now = Date.parse("2026-09-27T12:00:00.000Z");
    expect(formatSyncedAgo("2026-09-27T11:59:30.000Z", now)).toBe("just now");
    expect(formatSyncedAgo("2026-09-27T11:55:00.000Z", now)).toBe("5 min ago");
    expect(formatSyncedAgo("2026-09-27T09:00:00.000Z", now)).toBe("3 h ago");
    expect(formatSyncedAgo("2026-09-25T12:00:00.000Z", now)).toBe("2 d ago");
  });

  it("recognises the stale-push conflict", () => {
    expect(
      isStaleSyncError(
        "Issue changed on GitHub since the last sync — pull first",
      ),
    ).toBe(true);
    expect(isStaleSyncError("GitHub rejected the token")).toBe(false);
  });
});

describe("outsideIssueAuthor", () => {
  const url = "https://github.com/vibepod/board/issues/6";

  it("flags an issue whose author is not a maintainer", () => {
    expect(
      outsideIssueAuthor({
        githubIssueUrl: url,
        githubIssueAuthor: "stranger",
        githubIssueAuthorAssociation: "FIRST_TIME_CONTRIBUTOR",
      }),
    ).toBe("Issue by stranger (first time contributor), not a maintainer");
  });

  it("flags an issue whose author the board has not read yet", () => {
    expect(
      outsideIssueAuthor({
        githubIssueUrl: url,
        githubIssueAuthorAssociation: "UNVERIFIED",
      }),
    ).toContain("not checked yet");
  });

  it("leaves maintainers, unknown authors and tasks without an issue alone", () => {
    expect(
      outsideIssueAuthor({
        githubIssueUrl: url,
        githubIssueAuthor: "dev",
        githubIssueAuthorAssociation: "MEMBER",
      }),
    ).toBeNull();
    expect(outsideIssueAuthor({ githubIssueUrl: url })).toBeNull();
    expect(
      outsideIssueAuthor({ githubIssueAuthorAssociation: "NONE" }),
    ).toBeNull();
  });
});
