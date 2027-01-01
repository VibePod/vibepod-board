// @vitest-environment jsdom

import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TaskDateBadges, TaskDateFields } from "../src/client/TaskDates.js";

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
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
});

const daysFromNow = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

describe("dates of a task", () => {
  it("shows the priority, how late it is and the real deadline", () => {
    render(
      <MantineProvider>
        <TaskDateBadges
          priority="A"
          dueAt={daysFromNow(-3)}
          closesAt={daysFromNow(4)}
        />
      </MantineProvider>,
    );

    expect(screen.getByLabelText("Priority A")).toBeTruthy();
    expect(screen.getByText("3 days late")).toBeTruthy();
    expect(screen.getByText(/^closes /)).toBeTruthy();
  });

  it("says when it was done instead of how late it is", () => {
    render(
      <MantineProvider>
        <TaskDateBadges dueAt={daysFromNow(-3)} completedAt={daysFromNow(-1)} />
      </MantineProvider>,
    );

    expect(screen.getByText(/^done /)).toBeTruthy();
    expect(screen.queryByText(/late/)).toBeNull();
  });

  it("edits them in the task form", async () => {
    const changes: unknown[] = [];
    const Form = () => {
      const [draft, setDraft] = useState({
        priority: "" as const,
        dueAt: "",
        closesAt: "",
      });
      return (
        <TaskDateFields
          draft={draft}
          onChange={(patch) => {
            changes.push(patch);
            setDraft((current) => ({ ...current, ...patch }) as typeof draft);
          }}
        />
      );
    };
    render(
      <MantineProvider>
        <Form />
      </MantineProvider>,
    );

    await userEvent.type(screen.getByLabelText("Do by"), "2027-01-06T17:30");

    expect(changes.at(-1)).toEqual({ dueAt: "2027-01-06T17:30" });
  });
});
