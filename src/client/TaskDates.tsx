import {
  Badge,
  Group,
  Select,
  SimpleGrid,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { CalendarClock, CheckCheck } from "lucide-react";
import { type TaskPriority, taskPriorities } from "../shared/types.js";
import { formatDateTime } from "./dateTime.js";
import { dueText, shortDate } from "./taskDates.js";

const priorityColors: Record<TaskPriority, string> = {
  A: "dark",
  B: "gray",
  C: "gray",
};

type TaskDatesProps = {
  priority?: TaskPriority;
  dueAt?: string;
  closesAt?: string;
  completedAt?: string;
  size?: "xs" | "sm";
};

/** The priority and dates of a task as badges: when it is due, or when it was done. Nothing
 * shows for a task that has none of them. */
export const TaskDateBadges = ({
  priority,
  dueAt,
  closesAt,
  completedAt,
  size = "sm",
}: TaskDatesProps) => {
  const due = dueAt && !completedAt ? dueText(dueAt) : null;
  const closes = closesAt && !completedAt ? new Date(closesAt) : null;
  if (!priority && !due && !closes && !completedAt) return null;
  return (
    <Group className="task-dates" gap={6}>
      {priority && (
        <Badge
          variant={priority === "A" ? "filled" : "light"}
          color={priorityColors[priority]}
          size={size}
          radius="sm"
          aria-label={`Priority ${priority}`}
        >
          {priority}
        </Badge>
      )}
      {due && (
        <Tooltip label={`Do by ${formatDateTime(dueAt)}`}>
          <Badge
            variant="light"
            color={due.late ? "red" : "gray"}
            size={size}
            tt="none"
            leftSection={<CalendarClock size={12} aria-hidden />}
          >
            {due.text}
          </Badge>
        </Tooltip>
      )}
      {closes && (
        <Tooltip label={`Closes ${formatDateTime(closesAt)}`}>
          <Badge
            variant="outline"
            color={closes < new Date() ? "red" : "gray"}
            size={size}
            tt="none"
          >
            closes {shortDate(closes)}
          </Badge>
        </Tooltip>
      )}
      {completedAt && (
        <Tooltip label={`Done ${formatDateTime(completedAt)}`}>
          <Badge
            variant="light"
            color="green"
            size={size}
            tt="none"
            leftSection={<CheckCheck size={12} aria-hidden />}
          >
            done {shortDate(new Date(completedAt))}
          </Badge>
        </Tooltip>
      )}
    </Group>
  );
};

type PlanningDraft = {
  priority: TaskPriority | "";
  dueAt: string;
  closesAt: string;
};

type TaskDateFieldsProps = {
  draft: PlanningDraft;
  onChange: (patch: Partial<PlanningDraft>) => void;
};

/** Priority and dates in the task form. */
export const TaskDateFields = ({ draft, onChange }: TaskDateFieldsProps) => (
  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
    <Select
      label="Priority"
      value={draft.priority}
      onChange={(value) =>
        onChange({ priority: (value ?? "") as PlanningDraft["priority"] })
      }
      data={[
        { value: "", label: "None" },
        ...taskPriorities.map((value) => ({ value, label: value })),
      ]}
      allowDeselect={false}
    />
    <TextInput
      type="datetime-local"
      label="Do by"
      value={draft.dueAt}
      onChange={(event) => onChange({ dueAt: event.target.value })}
    />
    <TextInput
      type="datetime-local"
      label="Closes"
      description="The real deadline, if it is later."
      inputWrapperOrder={["label", "input", "description", "error"]}
      value={draft.closesAt}
      onChange={(event) => onChange({ closesAt: event.target.value })}
    />
  </SimpleGrid>
);
