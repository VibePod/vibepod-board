// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const timestamp = "2026-08-14T12:00:00.000Z";
const project = {
  id: "project-1",
  key: "APP",
  title: "Current Application",
  summary: "",
  createdAt: timestamp,
  updatedAt: timestamp,
};

const idea = (taskNumber: number, title: string) => ({
  id: `idea-${taskNumber}`,
  projectId: "project-1",
  taskNumber,
  title,
  summary: "",
  details: "",
  status: "ready",
  labels: [],
  acceptanceCriteria: [],
  dependsOn: [],
  blocks: [],
  blockedBy: [],
  createdAt: timestamp,
  updatedAt: timestamp,
});

const ideas = [
  idea(1, "Book the venue"),
  idea(2, "Order the food"),
  idea(3, "Print the badges"),
];

const card = {
  id: "card-1",
  projectId: "project-1",
  ideaId: "idea-1",
  title: "Book the venue",
  details: "",
  column: "ready",
  labels: [],
  dependsOn: [],
  blockedBy: [],
  attempts: 0,
  reviewRounds: 0,
  createdAt: timestamp,
  updatedAt: timestamp,
};

const note = {
  id: "note-1",
  projectId: "project-1",
  title: "Venue",
  kind: "notes",
  content: "The room holds 40 people.",
  linkedIdeaIds: ["idea-1", "idea-2"],
  linkedCardIds: [],
  createdAt: timestamp,
  updatedAt: timestamp,
};

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fakeBoard = () =>
  vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (init?.method === "PATCH" && path === "/api/documents/note-1") {
      return jsonResponse({ item: note });
    }
    if (path === "/api/auth/me") {
      return jsonResponse({ authenticated: true, username: "admin" });
    }
    if (path === "/api/projects") return jsonResponse({ items: [project] });
    if (path === "/api/ideas") return jsonResponse({ items: ideas });
    if (path === "/api/documents") return jsonResponse({ items: [note] });
    if (path === "/api/board") {
      return jsonResponse({
        columns: {
          ready: [card],
          planned: [],
          in_progress: [],
          review: [],
          pr_ready: [],
          done: [],
        },
      });
    }
    return jsonResponse({ error: "Not found" }, 404);
  });

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  class ResizeObserverStub {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

const open = async (path: string) => {
  window.history.replaceState(null, "", path);
  const fetchMock = fakeBoard();
  vi.stubGlobal("fetch", fetchMock);
  const { AppShell } = await import("../src/client/main.js");
  render(<AppShell />);
  return fetchMock;
};

const savedLinks = (fetchMock: ReturnType<typeof fakeBoard>) => {
  const patch = fetchMock.mock.calls.find(
    ([, init]) => init?.method === "PATCH",
  );
  return patch && JSON.parse(String(patch[1]?.body)).linkedIdeaIds;
};

const editNote = async () => {
  await userEvent.click(await screen.findByRole("button", { name: /Venue/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
  return screen.findByRole("dialog");
};

/** jsdom never opens the dropdown, so the option is clicked in the list its label names. */
const pickTask = (dialog: HTMLElement, label: string) => {
  const input = within(dialog).getByRole("textbox", { name: "Linked Tasks" });
  const option = Array.from(
    document.querySelectorAll(
      `[aria-labelledby="${input.id}-label"] [role="option"]`,
    ),
  ).find((entry) => entry.textContent === label);
  if (!option) throw new Error(`the note form does not offer ${label}`);
  fireEvent.click(option);
};

describe("tasks linked to a note", () => {
  it("keeps every link when only the text of the note changes", async () => {
    const fetchMock = await open("/projects/project-1/notes");
    const dialog = await editNote();

    await userEvent.type(within(dialog).getByLabelText(/^Content/), " And 20.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(savedLinks(fetchMock)).toEqual(["idea-1", "idea-2"]),
    );
  });

  it("links a note to one more task", async () => {
    const fetchMock = await open("/projects/project-1/notes");
    const dialog = await editNote();

    pickTask(dialog, "APP-3 Print the badges");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(savedLinks(fetchMock)).toEqual(["idea-1", "idea-2", "idea-3"]),
    );
  });

  it("lists the linked tasks below the note", async () => {
    await open("/projects/project-1/notes");
    await userEvent.click(await screen.findByRole("button", { name: /Venue/ }));

    expect(
      await screen.findByRole("button", { name: "APP-1 Book the venue" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "APP-2 Order the food" }),
    ).toBeTruthy();
    expect(screen.queryByText("APP-3 Print the badges")).toBeNull();
  });
});

describe("notes of a task", () => {
  it("shows a linked note in the task view and opens it", async () => {
    await open("/projects/project-1/board");
    await userEvent.click(await screen.findByText("Book the venue"));
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(
      await within(dialog).findByRole("button", { name: "Venue" }),
    );

    await waitFor(() =>
      expect(window.location.pathname).toBe("/projects/project-1/notes"),
    );
    expect(await screen.findByText("The room holds 40 people.")).toBeTruthy();
  });

  it("shows it for a task without a board card too", async () => {
    await open("/projects/project-1/notes");
    await userEvent.click(await screen.findByRole("button", { name: /Venue/ }));
    await userEvent.click(
      await screen.findByRole("button", { name: "APP-2 Order the food" }),
    );
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(
      within(dialog).getByRole("button", { name: "Venue" }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.pathname).toBe("/projects/project-1/notes");
  });
});
