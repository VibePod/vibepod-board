import type { Project } from "../shared/types.js";
import { activeProjects } from "./archivedProjects.js";
import {
  isPlanView,
  type NavigationState,
  type NavigationView,
} from "./navigation.js";

/** Views that are not inside a project, so choosing one leads to its tasks. */
const isOutsideProject = (view: NavigationView) =>
  view === "projects" || view === "archivedProjects" || isPlanView(view);

export const navigationForProjectSelection = (
  currentView: NavigationView,
  selectedProjectId: string,
): NavigationState => ({
  activeView: isOutsideProject(currentView) ? "ideas" : currentView,
  selectedProjectId,
});

export const shouldShowProjectSidebar = (
  activeView: NavigationView,
  hasSelectedProject: boolean,
): boolean => !isOutsideProject(activeView) && hasSelectedProject;

/** Archived projects are left out: they are opened from Archived projects. */
export const projectSelectorOptions = (projects: Project[]) =>
  activeProjects(projects).map((project) => ({
    value: project.id,
    label: `${project.key} - ${project.title}`,
  }));
