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

const otherProject = {
  ...project,
  id: "project-2",
  key: "OPS",
  title: "Operations",
};

const ideas = [
  idea(1, "Book the venue"),
  idea(2, "Order the food"),
  idea(3, "Print the badges"),
  { ...idea(7, "Renew the domain"), projectId: "project-2" },
  { ...idea(8, "Patch the router"), projectId: "project-2" },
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

const venueNote = {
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

const foodNote = {
  ...venueNote,
  id: "note-2",
  title: "Food",
  content: "Two people eat no gluten.",
  linkedIdeaIds: ["idea-2"],
};

/** The first note as the board holds it; a test may link it to other tasks. */
let note = venueNote;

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
    if (path === "/api/projects") {
      return jsonResponse({ items: [project, otherProject] });
    }
    if (path === "/api/ideas") return jsonResponse({ items: ideas });
    if (path === "/api/documents") {
      return jsonResponse({ items: [note, foodNote] });
    }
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
  note = venueNote;
  // jsdom has no layout to scroll.
  Element.prototype.scrollIntoView = vi.fn();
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

/** jsdom never opens a dropdown, so its options are read from the list the label names. */
const optionsOf = (dialog: HTMLElement, field: string) => {
  const input = within(dialog).getByRole("textbox", { name: field });
  return Array.from(
    document.querySelectorAll(
      `[aria-labelledby="${input.id}-label"] [role="option"]`,
    ),
  );
};

const pickTask = (dialog: HTMLElement, label: string) => {
  const option = optionsOf(dialog, "Linked Tasks").find(
    (entry) => entry.textContent === label,
  );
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

  it("names a task of another project by its own key", async () => {
    note = { ...venueNote, linkedIdeaIds: ["idea-7"] };
    const fetchMock = await open("/projects/project-1/notes");
    const dialog = await editNote();

    expect(
      screen.getByRole("button", {
        name: "OPS-7 Renew the domain",
        hidden: true,
      }),
    ).toBeTruthy();
    expect(within(dialog).getByText("OPS-7 Renew the domain")).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(savedLinks(fetchMock)).toEqual(["idea-7"]));
  });

  it("opens a task of another project over there", async () => {
    note = { ...venueNote, linkedIdeaIds: ["idea-7"] };
    await open("/projects/project-1/notes");
    await userEvent.click(await screen.findByRole("button", { name: /Venue/ }));
    await userEvent.click(
      await screen.findByRole("button", { name: "OPS-7 Renew the domain" }),
    );

    const dialog = await screen.findByRole("dialog");
    expect(window.location.pathname).toBe("/projects/project-2/tasks");
    expect(
      within(dialog).getByLabelText<HTMLInputElement>(/^Title/).value,
    ).toBe("Renew the domain");
    // The board refuses dependencies on tasks of another project.
    expect(
      optionsOf(dialog, "Depends on").map((option) => option.textContent),
    ).toEqual(["OPS-8 · Patch the router"]);
  });

  it("keeps a link to a task that is not shown to the user", async () => {
    note = { ...venueNote, linkedIdeaIds: ["idea-1", "idea-99"] };
    const fetchMock = await open("/projects/project-1/notes");
    const dialog = await editNote();

    expect(within(dialog).getByText("A task you can't open")).toBeTruthy();
    expect(within(dialog).queryByText("idea-99")).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(savedLinks(fetchMock)).toEqual(["idea-1", "idea-99"]),
    );
  });
});

describe("notes of a task", () => {
  it("shows a linked note in the task view and opens it", async () => {
    await open("/projects/project-1/board");
    await userEvent.click(await screen.findByText("Book the venue"));
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(
      await within(dialog).findByRole("link", { name: "Venue" }),
    );

    await waitFor(() =>
      expect(window.location.pathname).toBe("/projects/project-1/notes"),
    );
    expect(window.location.hash).toBe("#note-1");
    expect(await screen.findByText("The room holds 40 people.")).toBeTruthy();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce();

    // One step back is the board again.
    window.history.back();
    await waitFor(() =>
      expect(window.location.pathname).toBe("/projects/project-1/board"),
    );
  });

  it("leaves a click for a new tab to the browser", async () => {
    await open("/projects/project-1/board");
    await userEvent.click(await screen.findByText("Book the venue"));
    const dialog = await screen.findByRole("dialog");
    const link = await within(dialog).findByRole("link", { name: "Venue" });

    expect(link.getAttribute("href")).toBe("/projects/project-1/notes#note-1");
    // False once something calls preventDefault, which a plain click does.
    expect(fireEvent.click(link, { ctrlKey: true })).toBe(true);
    expect(window.location.pathname).toBe("/projects/project-1/board");
    expect(fireEvent.click(link)).toBe(false);
  });

  it("unfolds the note its address names", async () => {
    await open("/projects/project-1/notes#note-1");

    const control = await screen.findByRole("button", { name: /Venue/ });
    expect(control.getAttribute("aria-expanded")).toBe("true");
    await waitFor(() =>
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledOnce(),
    );
  });

  it("follows the address from note to note", async () => {
    await open("/projects/project-1/notes#note-1");
    const isOpen = (title: RegExp) =>
      screen.getByRole("button", { name: title }).getAttribute("aria-expanded");
    await screen.findByRole("button", { name: /Food/ });
    expect(isOpen(/Food/)).toBe("false");

    // Another address on the same page loads nothing anew.
    window.location.hash = "#note-2";
    await waitFor(() => expect(isOpen(/Food/)).toBe("true"));

    await userEvent.click(screen.getByRole("button", { name: /Food/ }));
    expect(isOpen(/Food/)).toBe("false");
    window.history.back();
    await waitFor(() => expect(window.location.hash).toBe("#note-1"));
    window.history.forward();
    await waitFor(() => expect(isOpen(/Food/)).toBe("true"));
  });

  it("shows it for a task without a board card too", async () => {
    await open("/projects/project-1/notes");
    await userEvent.click(await screen.findByRole("button", { name: /Venue/ }));
    await userEvent.click(
      await screen.findByRole("button", { name: "APP-2 Order the food" }),
    );
    const dialog = await screen.findByRole("dialog");

    await userEvent.click(within(dialog).getByRole("link", { name: "Venue" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.location.pathname).toBe("/projects/project-1/notes");
  });
});
