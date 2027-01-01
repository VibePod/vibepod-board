// @vitest-environment jsdom

import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PersonalPlan, PlanTask } from "../src/shared/types.js";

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

const task = (number: number, title: string, patch: Partial<PlanTask> = {}) =>
  ({
    id: `idea-${number}`,
    key: `FR-${number}`,
    projectId: project.id,
    title,
    state: "todo",
    column: "ready",
    labels: [],
    since: "2026-12-20",
    ...patch,
  }) as PlanTask;

const three = () => [
  task(11, "Publish part 2", {
    slot: "big3",
    position: 1,
    steps: [
      { text: "Copy it", done: true },
      { text: "Set the date", done: false },
    ],
  }),
  task(12, "Write to the venue", { slot: "big3", position: 2, steps: [] }),
  task(13, "Clean mailbox", { slot: "big3", position: 3, steps: [] }),
];

const emptyPlan = (): PersonalPlan => ({
  settings: {
    timeZone: "Europe/Vienna",
    periodDays: 14,
    periodEnd: "2027-01-09",
    project: { id: project.id, key: "FR", title: "Frogs" },
  },
  today: "2027-01-01",
  period: { start: "2026-12-27", end: "2027-01-09" },
  week: { start: "2026-12-27", end: "2027-01-02" },
  followingWeek: { start: "2027-01-03", end: "2027-01-09" },
  doneToday: 0,
  doneInPeriod: 0,
  big3: [],
  freeBig3: [1, 2, 3],
  hiddenBig3: [],
  big5: [],
  thisWeek: [],
  nextWeek: [],
  leftOver: [],
  later: [],
  doing: [],
  needsYou: [],
  comingUp: [],
  quick: [],
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const ideaOf = (item: PlanTask, text: string) => ({
  id: item.id,
  projectId: project.id,
  title: item.title,
  summary: "",
  details: text,
  acceptanceCriteria: [],
  updatedAt: timestamp,
});

let plan: PersonalPlan;
let details: string;
let isPhone: boolean;
let answer: (
  path: string,
  body: unknown,
) => Response | Promise<Response> | undefined;

const fakeBoard = () =>
  vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const given = await answer(path, body);
      if (given) return given;
      if (path === "/api/ideas/idea-11") {
        details = (body as { details: string }).details;
        return jsonResponse({
          item: ideaOf(plan.big3[0] as PlanTask, details),
        });
      }
      return jsonResponse({ items: [task(99, "Changed")], plan });
    }
    if (path === "/api/auth/me") {
      return jsonResponse({
        authenticated: true,
        username: "admin",
        role: "admin",
      });
    }
    if (path === "/api/plan") return jsonResponse(plan);
    if (path.startsWith("/api/plan/period")) {
      return jsonResponse({
        period: plan.period,
        offset: 0,
        done: 1,
        days: [
          {
            date: "2026-12-31",
            items: [task(9, "Grass for the cats", { state: "done" })],
          },
        ],
        hasEarlier: false,
      });
    }
    const page = path.match(/^\/api\/plan\/tasks\/(.+)$/)?.[1];
    if (page) {
      const found = [...plan.big3, ...plan.later].find(
        (item) => item.key === page,
      );
      return found
        ? jsonResponse({
            task: found,
            idea: ideaOf(found, found.id === "idea-11" ? details : ""),
            notes: [
              { id: "note-1", title: "Outline", content: "Three **parts**" },
            ],
          })
        : jsonResponse({ error: `Task not found: ${page}` }, 404);
    }
    if (path === "/api/projects") return jsonResponse({ items: [project] });
    if (path === "/api/board") {
      return jsonResponse({
        columns: {
          ready: [],
          planned: [],
          in_progress: [],
          review: [],
          pr_ready: [],
          done: [],
        },
      });
    }
    if (path === "/api/github") return jsonResponse({}, 404);
    return jsonResponse({ items: [] });
  });

beforeEach(() => {
  plan = emptyPlan();
  details = "Why\n\n- [x] Copy it\n- [ ] Set the date";
  isPhone = false;
  answer = () => undefined;
  window.localStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: isPhone && query === "(max-width: 900px)",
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
  vi.stubGlobal("scrollTo", vi.fn());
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

const writes = (fetchMock: ReturnType<typeof fakeBoard>) =>
  fetchMock.mock.calls
    .filter(([, init]) => init?.method && init.method !== "GET")
    .map(([path, init]) => [
      `${init?.method} ${String(path)}`,
      JSON.parse(String(init?.body ?? "null")),
    ]);

const at = (path: string) =>
  waitFor(() => expect(window.location.pathname).toBe(path));

describe("where the board opens", () => {
  it("opens on the focus while there is something in BIG 3", async () => {
    plan.big3 = three();
    await open("/");
    expect(
      await screen.findByRole("button", { name: /Publish part 2/ }),
    ).toBeTruthy();
    await at("/focus");
  });

  it("opens on today when BIG 3 is empty", async () => {
    await open("/");
    await screen.findByRole("heading", { name: "BIG 3" });
    await at("/today");
  });

  it("opens on the projects for somebody who does not plan here", async () => {
    plan.settings.project = undefined;
    await open("/");
    await screen.findByRole("heading", { name: "Projects" });
    await at("/projects");
  });
});

describe("focus", () => {
  beforeEach(() => {
    plan.big3 = three();
    plan.freeBig3 = [];
  });

  it("goes into a task, over to another one and back in one tap each", async () => {
    const user = userEvent.setup();
    await open("/focus");

    await user.click(
      await screen.findByRole("button", { name: /Publish part 2/ }),
    );
    await at("/focus/FR-11");
    await user.click(
      await screen.findByRole("button", { name: /Task 3: Clean mailbox/ }),
    );
    await at("/focus/FR-13");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Clean mailbox" }),
    ).toBeTruthy();

    // The switch took the place of the first task, so this is no longer way back.
    await user.click(screen.getByRole("button", { name: "Focus" }));
    await at("/focus");
  });

  it("does the same with the keys 1, 2, 3 and Escape", async () => {
    const user = userEvent.setup();
    await open("/focus");
    await screen.findByRole("button", { name: /Publish part 2/ });

    await user.keyboard("2");
    await at("/focus/FR-12");
    await user.click(await screen.findByLabelText("New step"));
    // Typing is not switching.
    await user.keyboard("3 boxes");
    expect(window.location.pathname).toBe("/focus/FR-12");
    await user.click(
      screen.getByRole("heading", { level: 1, name: "Write to the venue" }),
    );
    await user.keyboard("{Escape}");
    await at("/focus");
  });

  it("leads back to the page a task was opened from", async () => {
    const user = userEvent.setup();
    await open("/today");
    await user.click(
      await screen.findByRole("button", { name: /^Publish part 2/ }),
    );
    await at("/focus/FR-11");
    await user.click(await screen.findByRole("button", { name: "Today" }));
    await at("/today");
  });

  it("ticks a step off in the details of the task", async () => {
    const user = userEvent.setup();
    const fetchMock = await open("/focus/FR-11");

    expect(await screen.findByText("Why")).toBeTruthy();
    expect(screen.getByText("Outline")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: /Set the date/ }));

    expect(
      screen
        .getByRole("checkbox", { name: /Set the date/ })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([
        [
          "PATCH /api/ideas/idea-11",
          {
            details: "Why\n\n- [x] Copy it\n- [x] Set the date",
            expectedUpdatedAt: timestamp,
          },
        ],
      ]),
    );
    expect(screen.getByText("2 of 2 done")).toBeTruthy();
  });

  it("shows the task as it is when somebody else changed it first", async () => {
    const user = userEvent.setup();
    answer = (path) => {
      if (path !== "/api/ideas/idea-11") return undefined;
      details = "- [ ] Another step";
      return jsonResponse({ error: "Task FR-11 changed" }, 409);
    };
    await open("/focus/FR-11");

    await user.click(
      await screen.findByRole("checkbox", { name: /Set the date/ }),
    );

    expect((await screen.findByRole("alert")).textContent).toContain(
      "changed elsewhere",
    );
    expect(screen.getByRole("checkbox", { name: /Another step/ })).toBeTruthy();
  });

  it("does not save later ticks over what somebody else wrote", async () => {
    const user = userEvent.setup();
    details = "- [ ] One\n- [ ] Two";
    let refuse = () => {};
    answer = (path) => {
      if (path !== "/api/ideas/idea-11") return undefined;
      return new Promise((resolve) => {
        refuse = () => {
          details = "- [ ] One\n- [ ] Two\n- [ ] Three";
          resolve(jsonResponse({ error: "Task FR-11 changed" }, 409));
        };
      });
    };
    const fetchMock = await open("/focus/FR-11");

    await user.click(await screen.findByRole("checkbox", { name: /One/ }));
    // Ticked while the first tick is still on its way.
    await user.click(screen.getByRole("checkbox", { name: /Two/ }));
    refuse();

    expect((await screen.findByRole("alert")).textContent).toContain(
      "changed elsewhere",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(writes(fetchMock)).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: /Three/ })).toBeTruthy();
    for (const step of screen.getAllByRole("checkbox")) {
      expect(step.getAttribute("aria-checked")).toBe("false");
    }
  });

  it("goes on saving a task when another one is opened", async () => {
    const user = userEvent.setup();
    details = "- [ ] One\n- [ ] Two";
    const later = "2027-01-01T11:00:00.000Z";
    let finish = () => {};
    let saves = 0;
    answer = (path) => {
      if (path !== "/api/ideas/idea-11" || ++saves > 1) return undefined;
      return new Promise((resolve) => {
        finish = () => {
          const saved = ideaOf(
            plan.big3[0] as PlanTask,
            "- [x] One\n- [ ] Two",
          );
          resolve(jsonResponse({ item: { ...saved, updatedAt: later } }));
        };
      });
    };
    const fetchMock = await open("/focus/FR-11");
    await user.click(await screen.findByRole("checkbox", { name: /One/ }));
    await user.click(screen.getByRole("checkbox", { name: /Two/ }));

    await user.keyboard("2");
    await at("/focus/FR-12");
    expect(await screen.findByLabelText("New step")).toBeTruthy();
    finish();

    await waitFor(() => expect(writes(fetchMock)).toHaveLength(2));
    // On top of the version the first one left, not of the other task's.
    expect(writes(fetchMock)[1]).toEqual([
      "PATCH /api/ideas/idea-11",
      { details: "- [x] One\n- [x] Two", expectedUpdatedAt: later },
    ]);
    await user.keyboard("1");
    await at("/focus/FR-11");
    expect(await screen.findByText("2 of 2 done")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("finishes a task, goes back and can take it back", async () => {
    const user = userEvent.setup();
    const fetchMock = await open("/focus");
    await user.click(
      await screen.findByRole("button", { name: /Clean mailbox/ }),
    );
    const before = plan.big3[2] as PlanTask;
    answer = (path) => {
      if (path !== "/api/plan/states") return undefined;
      const finished = { ...before, state: "done" as const, column: "done" };
      plan = {
        ...plan,
        big3: [...plan.big3.slice(0, 2), finished as PlanTask],
        freeBig3: [3],
        doneToday: 1,
      };
      return jsonResponse({ items: [finished], plan });
    };

    await user.click(await screen.findByRole("button", { name: "Done" }));

    await at("/focus");
    expect(await screen.findByText("2 to go, 1 done today")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Free slot: pick one from BIG 5/ }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([
        [
          "POST /api/plan/states",
          { items: [{ task: "idea-13", state: "done" }] },
        ],
        // The card goes back to the very column it came from.
        ["PATCH /api/board/idea-13", { column: "ready" }],
      ]),
    );
  });

  it("does not offer to pause what a reviewer has", async () => {
    plan.big3[0] = task(11, "Publish part 2", {
      slot: "big3",
      position: 1,
      state: "doing",
      column: "pr_ready",
    });
    await open("/focus/FR-11");
    expect(await screen.findByRole("button", { name: "Done" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("says so when there is no such task", async () => {
    await open("/focus/FR-99");
    expect(await screen.findByText("Task not found: FR-99")).toBeTruthy();
  });
});

describe("plan", () => {
  it("asks which task makes room when BIG 3 is full", async () => {
    const user = userEvent.setup();
    plan.big3 = three();
    plan.freeBig3 = [];
    plan.thisWeek = [task(20, "Call the bank", { slot: "this_week" })];
    const fetchMock = await open("/plan");

    await user.click(
      await screen.findByRole("button", { name: /^Call the bank/ }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "BIG 3" }));
    expect(
      within(dialog).getByText(/BIG 3 is full. Which one goes back/),
    ).toBeTruthy();
    expect(writes(fetchMock)).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: /Write to the venue/ }),
    );

    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([
        [
          "POST /api/plan/moves",
          { items: [{ task: "idea-20", slot: "big3", replace: "idea-12" }] },
        ],
      ]),
    );
    expect((await screen.findByRole("status")).textContent).toContain(
      "FR-20 is in BIG 3, FR-12 in This week",
    );
  });

  it("keeps what is left over and asks about what is old", async () => {
    const user = userEvent.setup();
    plan.leftOver = [task(21, "Pitch the article", { slot: "left_over" })];
    plan.later = [
      task(22, "Test the thing", { slot: "later", since: "2025-10-08" }),
      task(23, "Read the book", { slot: "later" }),
    ];
    const fetchMock = await open("/plan");

    await user.click(
      await screen.findByRole("button", { name: "Keep FR-21 in this week" }),
    );
    await screen.findByRole("status");
    expect(screen.queryByRole("button", { name: "Drop FR-23" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Drop FR-22" }));

    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([
        [
          "POST /api/plan/moves",
          { items: [{ task: "idea-21", slot: "this_week" }] },
        ],
        ["PATCH /api/ideas/idea-22", { status: "denied" }],
      ]),
    );
  });

  it("shows a refusal and keeps the plan", async () => {
    const user = userEvent.setup();
    plan.thisWeek = [task(20, "Call the bank", { slot: "this_week" })];
    answer = (path) =>
      path === "/api/plan/states"
        ? jsonResponse({ error: "Project FR is archived" }, 409)
        : undefined;
    await open("/plan");

    await user.click(
      await screen.findByRole("button", { name: "Mark FR-20 as done" }),
    );

    expect((await screen.findByRole("alert")).textContent).toContain(
      "Project FR is archived",
    );
    expect(screen.getByRole("button", { name: /^Call the bank/ })).toBeTruthy();
  });
});

describe("today and done", () => {
  it("adds something to do, or something that is done", async () => {
    const user = userEvent.setup();
    const fetchMock = await open("/today");

    const entry = await screen.findByLabelText("New task");
    await user.type(entry, "[[A] Write the talk{Enter}");
    await waitFor(() => expect((entry as HTMLInputElement).value).toBe(""));
    await user.type(entry, "Water the plants");
    await user.click(screen.getByRole("button", { name: "Did it" }));

    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([
        [
          "POST /api/plan/tasks",
          { items: [{ title: "Write the talk", priority: "A" }] },
        ],
        [
          "POST /api/plan/tasks",
          { items: [{ title: "Water the plants", state: "done" }] },
        ],
      ]),
    );
  });

  it("shows what needs attention", async () => {
    plan.needsYou = [
      task(1, "Report errors as text", {
        need: "pull_request",
        since: "2026-11-16",
      }),
      task(2, "Translate it", { need: "answer", question: "Which locale?" }),
    ];
    await open("/today");

    const needs = (await screen.findByRole("heading", { name: "Needs you" }))
      .parentElement?.parentElement as HTMLElement;
    expect(needs.textContent).toContain("no pull request yet");
    expect(needs.textContent).toContain("asks: Which locale?");
    // There is nothing to tick off: somebody has to look first.
    expect(within(needs).queryByRole("button", { name: /Mark/ })).toBeNull();
  });

  it("lists what was done by day", async () => {
    await open("/done");
    expect(
      await screen.findByRole("button", { name: /Grass for the cats/ }),
    ).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "1 done so far, by day" }),
    ).toBeTruthy();
  });
});

describe("the first visit", () => {
  it("saves the time zone and asks for the personal project", async () => {
    plan.settings = { periodDays: 14, periodEnd: "2027-01-09" };
    const fetchMock = await open("/today");

    expect(
      await screen.findByRole("heading", {
        name: "Choose your personal project",
      }),
    ).toBeTruthy();
    // Without one, a new task has nowhere to go.
    expect(screen.queryByLabelText("New task")).toBeNull();
    await waitFor(() =>
      expect(writes(fetchMock)).toEqual([
        [
          "PATCH /api/plan/settings",
          {
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
        ],
      ]),
    );
  });
});

describe("on a phone", () => {
  it("has its pages at the bottom and shows the next step only", async () => {
    isPhone = true;
    const user = userEvent.setup();
    plan.big3 = three();
    await open("/focus");

    const card = await screen.findByRole("button", { name: /Publish part 2/ });
    expect(card.textContent).toContain("Next Set the date");
    expect(card.textContent).not.toContain("Copy it");
    const tabs = screen.getByRole("navigation", { name: "Plan" });
    await user.click(within(tabs).getByRole("button", { name: "Today" }));
    await at("/today");
    // The logo takes the place of the top bar.
    await user.click(screen.getByRole("button", { name: "Projects" }));
    await at("/projects");
  });
});
