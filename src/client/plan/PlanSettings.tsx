import {
  Button,
  Modal,
  NativeSelect,
  Select,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import type { PersonalPlan, Project } from "../../shared/types.js";
import { isSimpleProject } from "../projectWorkflow.js";
import type { PlanActions } from "./usePlan.js";

export const browserTimeZone = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Every time zone the browser knows, with the current one among them. */
const timeZones = (current: string) => {
  const known =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [];
  return [...new Set(["UTC", current, ...known])].filter(Boolean);
};

/** Simple projects come first: a personal project usually is one. */
const projectOptions = (projects: Project[]) =>
  [...projects]
    .filter((project) => !project.archivedAt)
    .sort(
      (a, b) =>
        Number(isSimpleProject(b)) - Number(isSimpleProject(a)) ||
        a.title.localeCompare(b.title),
    )
    .map((project) => ({
      value: project.id,
      label: `${project.key} - ${project.title}`,
    }));

/** Shown until a personal project is chosen: without one, a new task has nowhere to go. */
export const PlanSetup = ({
  projects,
  isBusy,
  onSave,
  onProjects,
}: {
  projects: Project[];
  isBusy: boolean;
  onSave: PlanActions["saveSettings"];
  onProjects: () => void;
}) => {
  const [project, setProject] = useState<string | null>(null);
  const options = projectOptions(projects);
  return (
    <section className="plan-section plan-setup">
      <div className="plan-section-head">
        <h2>Choose your personal project</h2>
      </div>
      <form
        className="plan-list"
        onSubmit={(event) => {
          event.preventDefault();
          if (project) void onSave({ project });
        }}
      >
        <p>
          New tasks go there, and it shows in nobody else's plan. A project with
          To do, Doing and Done fits best.
        </p>
        {options.length > 0 && (
          <div className="plan-setup-row">
            <Select
              aria-label="Personal project"
              placeholder="Select a project"
              data={options}
              value={project}
              onChange={setProject}
              searchable
            />
            <Button type="submit" disabled={!project || isBusy}>
              Use it
            </Button>
          </div>
        )}
        <button type="button" className="plan-more" onClick={onProjects}>
          Create one under Projects
        </button>
      </form>
    </section>
  );
};

/** How the plan counts days, and where new tasks go. */
export const PlanSettingsDialog = ({
  opened,
  plan,
  projects,
  error,
  isBusy,
  onClose,
  onSave,
}: {
  opened: boolean;
  plan: PersonalPlan;
  projects: Project[];
  error: string;
  isBusy: boolean;
  onClose: () => void;
  onSave: PlanActions["saveSettings"];
}) => {
  const { settings } = plan;
  const initial = () => ({
    project: settings.project?.id ?? "",
    timeZone: settings.timeZone ?? "UTC",
    periodDays: String(settings.periodDays),
    periodEnd: settings.periodEnd,
  });
  const [draft, setDraft] = useState(initial);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the dialog starts from what is saved each time it opens
  useEffect(() => {
    if (opened) setDraft(initial());
  }, [opened]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const saved = await onSave({
      ...draft,
      periodDays: Number(draft.periodDays),
    });
    if (saved) onClose();
  };

  return (
    <Modal opened={opened} onClose={onClose} title="Plan settings" centered>
      <form onSubmit={(event) => void save(event)}>
        <Stack gap="md">
          {error && (
            <p className="plan-alert" role="alert">
              {error}
            </p>
          )}
          <Select
            label="Personal project"
            description="New tasks go there, and 11 means its task 11."
            data={projectOptions(projects)}
            value={draft.project || null}
            onChange={(value) =>
              setDraft((current) => ({ ...current, project: value ?? "" }))
            }
            searchable
            clearable
          />
          <Select
            label="Time zone"
            data={timeZones(draft.timeZone)}
            value={draft.timeZone}
            onChange={(value) =>
              value && setDraft((current) => ({ ...current, timeZone: value }))
            }
            searchable
          />
          <NativeSelect
            label="Length of a period"
            data={[
              { value: "7", label: "1 week" },
              { value: "14", label: "2 weeks" },
              { value: "21", label: "3 weeks" },
              { value: "28", label: "4 weeks" },
            ]}
            value={draft.periodDays}
            onChange={(event) => {
              const periodDays = event.currentTarget.value;
              setDraft((current) => ({ ...current, periodDays }));
            }}
          />
          <TextInput
            type="date"
            label="Last day of any one period"
            value={draft.periodEnd}
            onChange={(event) => {
              const periodEnd = event.currentTarget.value;
              setDraft((current) => ({ ...current, periodEnd }));
            }}
            required
          />
          <Text size="sm" c="dimmed">
            The other periods follow from it, and a week ends on the same
            weekday.
          </Text>
          <Button type="submit" disabled={isBusy}>
            Save
          </Button>
        </Stack>
      </form>
    </Modal>
  );
};
