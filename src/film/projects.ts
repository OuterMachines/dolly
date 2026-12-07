import { projectFrom, type Project } from "@/film/project"

const modules = import.meta.glob("/projects/*/films.ts", { eager: true })

export const PROJECTS: ReadonlyArray<Project> = Object.entries(modules)
  .flatMap(([file, module]) => {
    const project = projectFrom(file.split("/")[2] ?? "", module)
    return project === undefined ? [] : [project]
  })
  .sort((left, right) => left.id.localeCompare(right.id))

export const projectOf = (id: string | null) =>
  PROJECTS.find((project) => project.id === id) ?? PROJECTS[0]
