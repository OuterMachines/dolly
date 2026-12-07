import { hash } from "@/film/math"

const SCRAMBLE =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789#%&*+=/<>"

const beginsAt = (start: number, index: number) => start + index * 0.035

export const settlesAt = (start: number, index: number) =>
  beginsAt(start, index) + 0.22 + hash(index + 50) * 0.25

const glyph = (index: number, time: number) =>
  SCRAMBLE[
    Math.floor(
      hash(index * 31.7 + Math.floor(time * 24) * 7.3) * SCRAMBLE.length,
    )
  ] ?? "#"

export const decode = (from: string, to: string, start: number, time: number) =>
  Array.from({ length: Math.max(from.length, to.length) }, (_, index) =>
    time < beginsAt(start, index)
      ? (from[index] ?? " ")
      : time < settlesAt(start, index)
        ? glyph(index, time)
        : (to[index] ?? " "),
  ).join("")
