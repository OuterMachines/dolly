import { Effect, Schema } from "effect"
import { FUNCTIONS, Material, type MaterialProblem } from "@/stage/material"

export class MaterialUnreadable extends Schema.TaggedError<MaterialUnreadable>()(
  "MaterialUnreadable",
  { message: Schema.String },
) {}

const address = (project: string, film: string) =>
  `/__film/shader?${new URLSearchParams({ project, film }).toString()}`

export const materialFile = (project: string, film: string) =>
  `projects/${project}/shaders/${film}.json`

export const loadMaterial = (project: string, film: string) =>
  Effect.tryPromise({
    try: () =>
      fetch(address(project, film)).then((response) =>
        response.status === 204
          ? undefined
          : response.ok
            ? response.text()
            : Promise.reject(
                new Error(`the studio answered ${response.status}`),
              ),
      ),
    catch: (cause) =>
      new MaterialUnreadable({
        message: `${materialFile(project, film)} could not be read: ${String(cause)}`,
      }),
  }).pipe(
    Effect.flatMap((text) =>
      text === undefined
        ? Effect.succeed(undefined)
        : Schema.decodeUnknownEffect(Schema.fromJsonString(Material))(
            text,
          ).pipe(
            Effect.mapError(
              () =>
                new MaterialUnreadable({
                  message: `${materialFile(project, film)} is not a material Dolly can read.`,
                }),
            ),
          ),
    ),
  )

export const saveMaterial = (
  project: string,
  film: string,
  material: Material,
) =>
  fetch(address(project, film), {
    method: "POST",
    body: `${JSON.stringify(material, null, 2)}\n`,
  })

export const forgetMaterial = (project: string, film: string) =>
  fetch(address(project, film), { method: "DELETE" })

export const describeProblem = (
  material: Material,
  problem: MaterialProblem,
) => {
  const where =
    problem.at === FUNCTIONS
      ? "Shared functions"
      : (material.nodes.find((node) => node.id === problem.at)?.title ??
        "The graph")
  return `${where}${problem.line === undefined ? "" : `, line ${problem.line}`}: ${problem.message}`
}
