import { Anchor, Badge, Group, Paper, Stack, Text } from "@mantine/core";
import type { Idea, PlanDocument, Project } from "../shared/types.js";
import { noteAddress, taskLinkLabel } from "./noteLinkUtils.js";

type LinkedNotesProps = {
  notes: PlanDocument[];
  onOpen: (note: PlanDocument) => void;
};

/** The notes linked to a task, in the task view. A task without any shows nothing. */
export const LinkedNotes = ({ notes, onOpen }: LinkedNotesProps) =>
  notes.length === 0 ? null : (
    <Paper className="overview-section" withBorder radius="md" p="md">
      <Text size="xs" fw={700} tt="uppercase" c="dimmed" mb="xs">
        Notes
      </Text>
      <Stack gap={6}>
        {notes.map((note) => (
          <Group key={note.id} gap="xs">
            <Anchor
              href={noteAddress(note)}
              size="sm"
              onClick={(event) => {
                // A click for a new tab or window is the browser's.
                if (event.metaKey || event.ctrlKey || event.shiftKey) return;
                event.preventDefault();
                onOpen(note);
              }}
            >
              {note.title}
            </Anchor>
            <Badge variant="light" color="violet" size="sm">
              {note.kind}
            </Badge>
          </Group>
        ))}
      </Stack>
    </Paper>
  );

type NoteTasksProps = {
  tasks: Idea[];
  projects: Project[];
  onOpen: (ideaId: string) => void;
};

/** The tasks a note is linked to, below its text. */
export const NoteTasks = ({ tasks, projects, onOpen }: NoteTasksProps) =>
  tasks.length === 0 ? null : (
    <Stack gap={4}>
      <Text size="sm" fw={600}>
        Linked tasks
      </Text>
      {tasks.map((task) => (
        <Anchor
          key={task.id}
          component="button"
          type="button"
          size="sm"
          ta="left"
          onClick={() => onOpen(task.id)}
        >
          {taskLinkLabel(task, projects)}
        </Anchor>
      ))}
    </Stack>
  );
