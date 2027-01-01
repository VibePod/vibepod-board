import type { Idea, PlanDocument } from "../shared/types.js";
import { formatTaskId } from "./taskIdentity.js";

/** What a task is called where a note is linked to it: `APP-12 Write the guide`. */
export const taskLinkLabel = (idea: Idea, projectKey: string) =>
  `${formatTaskId(projectKey, idea.taskNumber)} ${idea.title}`;

export const notesOfTask = (ideaId: string, documents: PlanDocument[]) =>
  documents.filter((document) => document.linkedIdeaIds.includes(ideaId));

/** The tasks a note is linked to, in the order they were linked. */
export const tasksOfNote = (document: PlanDocument, ideas: Idea[]) => {
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  return document.linkedIdeaIds.flatMap((id) => byId.get(id) ?? []);
};
