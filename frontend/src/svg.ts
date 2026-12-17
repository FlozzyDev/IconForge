/** Reads the tracer's SVG into shapes that can be drawn, edited and written back in the same form. */

export type Point = [number, number]
/** One piece of an outline: a line to `to`, or a cubic curve when `c` holds its two control points. */
export interface Seg { c?: [number, number, number, number]; to: Point }
/** One closed outline. A path with a hole has two. */
export interface Sub { start: Point; segs: Seg[] }
export interface Round { cx: number; cy: number; rx: number; ry: number; turn: number }

export interface Shape {
  kind: "path" | "circle" | "ellipse"
  fill: string
  id?: string
  evenodd?: boolean
  subs: Sub[]
  round?: Round
}

export interface Drawing {
  width: number
  height: number
  shapes: Shape[]
}

const ELEMENT = /<(path|circle|ellipse)\b([^>]*)\/>/g
const ATTRIBUTE = /([\w-]+)="([^"]*)"/g
const TOKEN = /([MLCZ])|(-?\d*\.?\d+)/g

const fmt = (value: number) => String(Math.round(value * 100) / 100)
const pair = (x: number, y: number) => `${fmt(x)} ${fmt(y)}`

function readPath(d: string): Sub[] {
  const subs: Sub[] = []
  let command = ""
  let numbers: number[] = []
  const flush = () => {
    if (command === "M" && numbers.length >= 2) {
      subs.push({ start: [numbers[0], numbers[1]], segs: [] })
    } else if (subs.length) {
      const size = command === "C" ? 6 : 2
      for (let i = 0; i + size <= numbers.length; i += size) {
        const n = numbers.slice(i, i + size)
        subs[subs.length - 1].segs.push(size === 6 ? { c: [n[0], n[1], n[2], n[3]], to: [n[4], n[5]] } : { to: [n[0], n[1]] })
      }
    }
    numbers = []
  }
  for (const match of d.matchAll(TOKEN)) {
    if (match[1]) {
      flush()
      command = match[1]
    } else {
      numbers.push(Number(match[2]))
    }
  }
  flush()
  return subs
}

export function pathD(subs: Sub[]): string {
  return subs
    .map((sub) => `M${pair(...sub.start)}` + sub.segs.map((seg) =>
      seg.c ? `C${pair(seg.c[0], seg.c[1])} ${pair(seg.c[2], seg.c[3])} ${pair(...seg.to)}` : `L${pair(...seg.to)}`).join("") + "Z")
    .join("")
}

export function readDrawing(svg: string): Drawing {
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)
  const drawing: Drawing = { width: box ? Number(box[1]) : 1, height: box ? Number(box[2]) : 1, shapes: [] }
  for (const [, kind, rest] of svg.matchAll(ELEMENT)) {
    const attrs: Record<string, string> = {}
    for (const [, key, value] of rest.matchAll(ATTRIBUTE)) attrs[key] = value
    const shape: Shape = { kind: kind as Shape["kind"], fill: attrs.fill, id: attrs.id, subs: [] }
    if (kind === "path") {
      shape.subs = readPath(attrs.d ?? "")
      shape.evenodd = attrs["fill-rule"] === "evenodd"
    } else {
      const turn = /rotate\(([-\d.]+)/.exec(attrs.transform ?? "")
      shape.round = {
        cx: Number(attrs.cx), cy: Number(attrs.cy),
        rx: Number(attrs.r ?? attrs.rx), ry: Number(attrs.r ?? attrs.ry),
        turn: turn ? Number(turn[1]) : 0,
      }
    }
    drawing.shapes.push(shape)
  }
  return drawing
}

/** The SVG text for these shapes, line for line as the tracer writes it. */
export function writeDrawing(width: number, height: number, shapes: Shape[]): string {
  const lines = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`]
  for (const shape of shapes) {
    const head = `<${shape.kind}${shape.id ? ` id="${shape.id}"` : ""} fill="${shape.fill}"`
    if (shape.kind === "path") {
      lines.push(`${head}${shape.evenodd ? ' fill-rule="evenodd"' : ""} d="${pathD(shape.subs)}"/>`)
    } else if (shape.round) {
      const { cx, cy, rx, ry, turn } = shape.round
      if (shape.kind === "circle") lines.push(`${head} cx="${fmt(cx)}" cy="${fmt(cy)}" r="${fmt(rx)}"/>`)
      else lines.push(`${head} cx="${fmt(cx)}" cy="${fmt(cy)}" rx="${fmt(rx)}" ry="${fmt(ry)}"${turn ? ` transform="rotate(${fmt(turn)} ${fmt(cx)} ${fmt(cy)})"` : ""}/>`)
    }
  }
  lines.push("</svg>")
  return lines.join("\n") + "\n"
}

/** True when the outline's last piece ends where it starts, so its last point is the first again. */
export const returns = (sub: Sub) => {
  const last = sub.segs[sub.segs.length - 1]
  return !!last && Math.abs(last.to[0] - sub.start[0]) < 0.006 && Math.abs(last.to[1] - sub.start[1]) < 0.006
}

/** The anchors of one outline, each once. Anchor 0 is the start; anchor k ends piece k - 1. */
export function anchorsOf(sub: Sub): Point[] {
  const ends = sub.segs.map((seg) => seg.to)
  if (returns(sub)) ends.pop()
  return [sub.start, ...ends]
}

/** Each control handle of one outline as [anchor x, anchor y, handle x, handle y, piece, 0 or 1]. */
export function handlesOf(sub: Sub): [number, number, number, number, number, number][] {
  const found: [number, number, number, number, number, number][] = []
  let at = sub.start
  sub.segs.forEach((seg, index) => {
    if (seg.c) {
      found.push([at[0], at[1], seg.c[0], seg.c[1], index, 0])
      found.push([seg.to[0], seg.to[1], seg.c[2], seg.c[3], index, 1])
    }
    at = seg.to
  })
  return found
}

/** The four points an editor shows on a circle or ellipse. */
export function roundPoints({ cx, cy, rx, ry, turn }: Round): Point[] {
  const angle = (turn * Math.PI) / 180
  return [[rx, 0], [0, ry], [-rx, 0], [0, -ry]].map(([dx, dy]) => [
    cx + dx * Math.cos(angle) - dy * Math.sin(angle),
    cy + dx * Math.sin(angle) + dy * Math.cos(angle),
  ])
}
