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
  key: "FR",
  title: "Frogs",
  summary: "",
  workflow: "simple",
  createdAt: timestamp,
  updatedAt: timestamp,
};

const idea = {
  id: "idea-1",
  projectId: "project-1",
  taskNumber: 1,
  title: "Water the plants",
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
};

const card = {
  id: "card-1",
  projectId: "project-1",
  ideaId: "idea-1",
  title: "Water the plants",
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

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fakeBoard = (shown = project) =>
  vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (init?.method && init.method !== "GET") {
      return jsonResponse({ item: { ...idea, id: "idea-2" } });
    }
    if (path === "/api/auth/me") {
      return jsonResponse({
        authenticated: true,
        username: "admin",
        role: "admin",
      });
    }
    if (path.startsWith("/api/projects")) {
      return jsonResponse({ items: [shown] });
    }
    if (path === "/api/ideas") return jsonResponse({ items: [idea] });
    if (path === "/api/documents") return jsonResponse({ items: [] });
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
  window.localStorage.clear();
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

const open = async (path: string, shown = project) => {
  window.history.replaceState(null, "", path);
  const fetchMock = fakeBoard(shown);
  vi.stubGlobal("fetch", fetchMock);
  const { AppShell } = await import("../src/client/main.js");
  render(<AppShell />);
  return fetchMock;
};

const writes = (fetchMock: ReturnType<typeof fakeBoard>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method && init.method !== "GET")
    .map(([path, init]) => ({
      path: String(path),
      method: init?.method,
      body: JSON.parse(String(init?.body)),
    }));

describe("a simple project", () => {
  it("shows To do, Doing and Done, and nothing of the automation", async () => {
    await open("/projects/project-1/board");
    await screen.findByText("Water the plants");

    const columns = screen
      .getAllByRole("heading", { level: 4 })
      .map((heading) => heading.textContent);
    expect(columns).toEqual(["To do", "Water the plants", "Doing", "Done"]);
    expect(screen.queryByLabelText("Plan all ready tasks")).toBeNull();
    // Planned is for agents, so a card can't go there either.
    expect(screen.queryByLabelText("Plan Water the plants")).toBeNull();
    expect(screen.queryByText(/workers?/i)).toBeNull();
  });

  it("leaves reviews and pull requests out of the task view", async () => {
    await open("/projects/project-1/board");
    await userEvent.click(await screen.findByText("Water the plants"));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("To do")).toBeTruthy();
    expect(within(dialog).queryByText(/approvals/i)).toBeNull();
    expect(within(dialog).queryByText(/pull request/i)).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: /PR|^Plan/ }),
    ).toBeNull();
  });

  it("offers no refinement in the task form and creates the task once", async () => {
    const fetchMock = await open("/projects/project-1/tasks");
    await userEvent.click(
      await screen.findByRole("button", { name: "Add Task" }),
    );
    const dialog = await screen.findByRole("dialog");
    expect(
      (within(dialog).getByLabelText("Status") as HTMLInputElement).value,
    ).toBe("on the board");

    await userEvent.type(
      within(dialog).getByLabelText(/^Title/),
      "Cut the grass",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(writes(fetchMock).length).toBeGreaterThan(0));
    expect(writes(fetchMock)[0]).toMatchObject({
      path: "/api/ideas",
      method: "POST",
      body: { title: "Cut the grass" },
    });
  });

  it("is chosen in the project dialog, before the rest is saved", async () => {
    const fetchMock = await open("/", { ...project, workflow: "agents" });
    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByLabelText("Required approvals")).toBeTruthy();

    // jsdom never opens the dropdown, so the option is clicked in its hidden list.
    const input = within(dialog).getByRole("textbox", { name: "Workflow" });
    const option = Array.from(
      document.querySelectorAll(
        `[aria-labelledby="${input.id}-label"] [role="option"]`,
      ),
    ).find((entry) => entry.textContent === "Simple");
    fireEvent.click(option as Element);
    expect(within(dialog).queryByLabelText("Required approvals")).toBeNull();
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(writes(fetchMock)).toHaveLength(2));
    expect(writes(fetchMock)[0]).toEqual({
      path: "/api/projects/project-1/workflow",
      method: "PUT",
      body: { workflow: "simple" },
    });
    expect(writes(fetchMock)[1].path).toBe("/api/projects/project-1");
  });
});
