import { Schema } from "effect"

export const MaterialNode = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  dot: Schema.String,
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  code: Schema.String,
})

export type MaterialNode = typeof MaterialNode.Type

export const MaterialWire = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
})

export type MaterialWire = typeof MaterialWire.Type

export const Material = Schema.Struct({
  functions: Schema.String,
  nodes: Schema.Array(MaterialNode),
  wires: Schema.Array(MaterialWire),
})

export type Material = typeof Material.Type

export const OUTPUT_NODE = "output"

export const FUNCTIONS = "functions"

const GRAPH = "graph"

const PORT_TYPES = ["float", "vec2", "vec3", "vec4"] as const

export type PortType = (typeof PORT_TYPES)[number]

export interface Port {
  readonly name: string
  readonly type: PortType
}

export interface Signature {
  readonly name: string
  readonly nameAt: readonly [number, number]
  readonly returns: PortType | undefined
  readonly inputs: ReadonlyArray<Port>
  readonly outputs: ReadonlyArray<Port>
  readonly order: ReadonlyArray<"in" | "out">
}

export interface MaterialProblem {
  readonly at: string
  readonly line: number | undefined
  readonly message: string
}

export type Parsed =
  | { readonly ok: true; readonly signature: Signature }
  | { readonly ok: false; readonly message: string }

interface Region {
  readonly at: string
  readonly first: number
  readonly last: number
}

export type Compiled =
  | {
      readonly ok: true
      readonly source: string
      readonly regions: ReadonlyArray<Region>
    }
  | { readonly ok: false; readonly problem: MaterialProblem }

const HEADER =
  /^\s*(?<returns>[A-Za-z_]\w*)\s+(?<name>[A-Za-z_]\w*)\s*\((?<params>[^)]*)\)\s*\{/du

const PARAM =
  /^(?:(?<qualifier>in|out)\s+)?(?<type>\w+)\s+(?<name>[A-Za-z_]\w*)$/u

const NODE_ID = /^[a-z][a-z0-9]*$/u

const SIZE: Readonly<Record<PortType, number>> = {
  float: 1,
  vec2: 2,
  vec3: 3,
  vec4: 4,
}

const ZERO: Readonly<Record<PortType, string>> = {
  float: "0.0",
  vec2: "vec2(0.0)",
  vec3: "vec3(0.0)",
  vec4: "vec4(0.0)",
}

const portType = (value: string): PortType | undefined =>
  PORT_TYPES.find((type) => type === value)

const SHAPE =
  "A node is one GLSL function, as in vec3 color(vec3 color, float amount) { … }: inputs are its parameters, and what it returns and its out parameters are its outputs."

export const parseNode = (code: string): Parsed => {
  const header = HEADER.exec(code)
  const nameAt = header?.indices?.groups?.["name"]
  const groups = header?.groups
  if (
    header === null ||
    groups === undefined ||
    nameAt === undefined ||
    !code.trimEnd().endsWith("}")
  ) {
    return { ok: false, message: SHAPE }
  }
  const name = groups["name"] ?? ""
  const returnsText = groups["returns"] ?? ""
  const returns = portType(returnsText)
  if (returns === undefined && returnsText !== "void") {
    return {
      ok: false,
      message: `It returns ${returnsText}: a node returns float, vec2, vec3, vec4 or void.`,
    }
  }
  const listed = (groups["params"] ?? "").trim()
  const params =
    listed === "" || listed === "void"
      ? []
      : listed.split(",").map((param) => PARAM.exec(param.trim())?.groups)
  const inputs: Array<Port> = []
  const outputs: Array<Port> =
    returns === undefined ? [] : [{ name, type: returns }]
  const order: Array<"in" | "out"> = []
  for (const param of params) {
    const type = param === undefined ? undefined : portType(param["type"] ?? "")
    if (param === undefined || type === undefined) {
      return {
        ok: false,
        message:
          "Each parameter is a float, vec2, vec3 or vec4 with a name, after out when it is an output.",
      }
    }
    const port = { name: param["name"] ?? "", type }
    if (param["qualifier"] === "out") {
      outputs.push(port)
      order.push("out")
    } else {
      inputs.push(port)
      order.push("in")
    }
  }
  const names = [...inputs, ...outputs].map((port) => port.name)
  const twice = names.find((port, index) => names.indexOf(port) !== index)
  if (twice !== undefined) {
    return {
      ok: false,
      message: `Two ports are named ${twice}: the function's name is the output it returns.`,
    }
  }
  return {
    ok: true,
    signature: { name, nameAt, returns, inputs, outputs, order },
  }
}

export const splitPort = (reference: string) => {
  const at = reference.indexOf(".")
  return at < 0
    ? { node: reference, port: "" }
    : { node: reference.slice(0, at), port: reference.slice(at + 1) }
}

const convert = (expression: string, from: PortType, to: PortType) => {
  if (from === to) {
    return expression
  }
  if (from === "float") {
    return `${to}(${expression})`
  }
  if (to === "float") {
    return `${expression}.x`
  }
  if (SIZE[to] < SIZE[from]) {
    return `${expression}.${"xyzw".slice(0, SIZE[to])}`
  }
  if (to === "vec3") {
    return `vec3(${expression}, 0.0)`
  }
  return from === "vec3"
    ? `vec4(${expression}, 1.0)`
    : `vec4(${expression}, 0.0, 1.0)`
}

const variable = (node: string, port: string) => `m_${node}_${port}`

const lineCount = (text: string) => text.split("\n").length

export const feeds = (
  material: Material,
  from: string,
  to: string,
): boolean => {
  const seen = new Set<string>()
  const visit = (node: string): boolean => {
    if (node === to) {
      return true
    }
    if (seen.has(node)) {
      return false
    }
    seen.add(node)
    return material.wires
      .filter((wire) => splitPort(wire.from).node === node)
      .some((wire) => visit(splitPort(wire.to).node))
  }
  return visit(from)
}

export const compileMaterial = (
  material: Material,
  prelude: string,
): Compiled => {
  const fail = (at: string, message: string): Compiled => ({
    ok: false,
    problem: { at, line: undefined, message },
  })
  const nodes = new Map(material.nodes.map((node) => [node.id, node]))
  const badId = material.nodes.find((node) => !NODE_ID.test(node.id))
  if (badId !== undefined) {
    return fail(
      badId.id,
      `${badId.id} is not a node id: ids are lowercase letters and digits.`,
    )
  }
  if (!nodes.has(OUTPUT_NODE)) {
    return fail(GRAPH, "The material has no Output node.")
  }
  const parsed = new Map<string, Signature>()
  for (const node of material.nodes) {
    const result = parseNode(node.code)
    if (result.ok) {
      parsed.set(node.id, result.signature)
    }
  }
  const incoming = new Map<
    string,
    { readonly node: string; readonly port: Port | undefined }
  >()
  for (const wire of material.wires) {
    const from = splitPort(wire.from)
    const to = splitPort(wire.to)
    const source = parsed
      .get(from.node)
      ?.outputs.find((port) => port.name === from.port)
    const target = parsed
      .get(to.node)
      ?.inputs.find((port) => port.name === to.port)
    const broken = nodes.has(from.node) && !parsed.has(from.node)
    if (target !== undefined && (source !== undefined || broken)) {
      incoming.set(wire.to, { node: from.node, port: source })
    }
  }
  const order: Array<string> = []
  const state = new Map<string, "visiting" | "done">()
  const visit = (id: string): MaterialProblem | undefined => {
    const seen = state.get(id)
    if (seen === "done") {
      return undefined
    }
    if (seen === "visiting") {
      return {
        at: id,
        line: undefined,
        message: "This node feeds itself through its wires.",
      }
    }
    state.set(id, "visiting")
    const node = nodes.get(id)
    const result = parseNode(node?.code ?? "")
    if (!result.ok) {
      return { at: id, line: undefined, message: result.message }
    }
    for (const input of result.signature.inputs) {
      const source = incoming.get(`${id}.${input.name}`)
      const problem = source === undefined ? undefined : visit(source.node)
      if (problem !== undefined) {
        return problem
      }
    }
    state.set(id, "done")
    order.push(id)
    return undefined
  }
  const problem = visit(OUTPUT_NODE)
  if (problem !== undefined) {
    return { ok: false, problem }
  }
  const output = parsed.get(OUTPUT_NODE)
  if (output?.returns === undefined) {
    return fail(
      OUTPUT_NODE,
      "The Output node returns the pixel, so it needs a return type such as vec4.",
    )
  }
  const regions: Array<Region> = []
  let source = prelude.endsWith("\n") ? prelude : `${prelude}\n`
  const append = (at: string, text: string) => {
    const first = lineCount(source)
    source += `${text.trimEnd()}\n\n`
    regions.push({ at, first, last: first + lineCount(text.trimEnd()) - 1 })
  }
  append(FUNCTIONS, material.functions)
  for (const id of order) {
    const signature = parsed.get(id)
    const code = nodes.get(id)?.code
    if (signature !== undefined && code !== undefined) {
      const [start, end] = signature.nameAt
      append(id, `${code.slice(0, start)}node_${id}${code.slice(end)}`)
    }
  }
  const body: Array<string> = [
    "void main() {",
    "  if (silhouette > 0.5) {",
    "    fragColor = vec4(1.0, 1.0, 1.0, mix(1.0, vDepth, depthInAlpha));",
    "    return;",
    "  }",
  ]
  for (const id of order) {
    const signature = parsed.get(id)
    if (signature === undefined) {
      continue
    }
    const outs =
      signature.returns === undefined
        ? signature.outputs
        : signature.outputs.slice(1)
    for (const port of outs) {
      body.push(`  ${port.type} ${variable(id, port.name)};`)
    }
    let inputIndex = 0
    let outputIndex = 0
    const args = signature.order.map((side) => {
      if (side === "out") {
        const port = outs[outputIndex]
        outputIndex += 1
        return port === undefined ? "" : variable(id, port.name)
      }
      const port = signature.inputs[inputIndex]
      inputIndex += 1
      if (port === undefined) {
        return ""
      }
      const source = incoming.get(`${id}.${port.name}`)
      return source?.port === undefined
        ? ZERO[port.type]
        : convert(
            variable(source.node, source.port.name),
            source.port.type,
            port.type,
          )
    })
    const call = `node_${id}(${args.join(", ")})`
    if (id === OUTPUT_NODE) {
      body.push(
        `  fragColor = ${convert(call, signature.returns ?? "vec4", "vec4")};`,
      )
    } else if (signature.returns === undefined) {
      body.push(`  ${call};`)
    } else {
      body.push(
        `  ${signature.returns} ${variable(id, signature.name)} = ${call};`,
      )
    }
  }
  body.push("}")
  source += `${body.join("\n")}\n`
  return { ok: true, source, regions }
}

const ERROR_LINE = /ERROR:\s*\d+:(?<line>\d+):\s*(?<message>.*)/u

export const shaderProblem = (
  log: string,
  fullSource: string,
  compiled: Extract<Compiled, { ok: true }>,
): MaterialProblem => {
  const found = ERROR_LINE.exec(log)?.groups
  const start = fullSource.indexOf(compiled.source)
  if (found === undefined || start < 0) {
    return {
      at: GRAPH,
      line: undefined,
      message: log.trim() === "" ? "The shader did not compile." : log.trim(),
    }
  }
  const line =
    Number(found["line"]) - (lineCount(fullSource.slice(0, start)) - 1)
  const message = (found["message"] ?? "").trim()
  const region = compiled.regions.find(
    (candidate) => line >= candidate.first && line <= candidate.last,
  )
  return region === undefined
    ? { at: GRAPH, line: undefined, message }
    : { at: region.at, line: line - region.first + 1, message }
}
