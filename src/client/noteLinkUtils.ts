import type { Idea, PlanDocument, Project } from "../shared/types.js";
import { formatNavigationPath } from "./navigation.js";
import { formatTaskId } from "./taskIdentity.js";

/**
 * What a task is called where a note is linked to it: `APP-12 Write the guide`.
 * A note can be linked to tasks of other projects, so the key is the one of the
 * task's own project.
 */
export const taskLinkLabel = (idea: Idea, projects: Project[]) => {
  const project = projects.find((item) => item.id === idea.projectId);
  return project
    ? `${formatTaskId(project.key, idea.taskNumber)} ${idea.title}`
    : idea.title;
};

export const notesOfTask = (ideaId: string, documents: PlanDocument[]) =>
  documents.filter((document) => document.linkedIdeaIds.includes(ideaId));

/** The tasks a note is linked to, in the order they were linked. */
export const tasksOfNote = (document: PlanDocument, ideas: Idea[]) => {
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  return document.linkedIdeaIds.flatMap((id) => byId.get(id) ?? []);
};

/**
 * What the note form offers: the tasks of its project, and the ones from
 * elsewhere that the note is linked to already. Those would show as bare ids
 * otherwise.
 */
export const noteTaskOptions = (
  linkedIdeaIds: string[],
  projectIdeas: Idea[],
  ideas: Idea[],
  projects: Project[],
) => {
  const own = new Set(projectIdeas.map((idea) => idea.id));
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  const option = (id: string, idea?: Idea) => ({
    value: id,
    label: idea ? taskLinkLabel(idea, projects) : "A task you can't open",
  });
  return [
    ...projectIdeas.map((idea) => option(idea.id, idea)),
    ...linkedIdeaIds
      .filter((id) => !own.has(id))
      .map((id) => option(id, byId.get(id))),
  ];
};

/** The address of a note: the notes of its project, with this one unfolded. */
export const noteAddress = (note: PlanDocument) =>
  `${formatNavigationPath({
    activeView: "documents",
    selectedProjectId: note.projectId,
  })}#${note.id}`;

/** The id of the note such an address leads to, or nothing. */
export const noteInAddress = (hash: string) => hash.replace(/^#/, "");
