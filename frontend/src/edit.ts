/** Changes to one shape made by hand. Each returns a new shape, or null when nothing is left of it. */
import { anchorsOf, returns, type Point, type Seg, type Shape, type Sub } from "./svg"

const copy = (sub: Sub): Sub => ({ start: [...sub.start], segs: sub.segs.map((seg) => ({ c: seg.c && [...seg.c], to: [...seg.to] })) })
const withSub = (shape: Shape, index: number, sub: Sub | null): Shape | null => {
  const subs = shape.subs.flatMap((old, i) => (i === index ? (sub ? [sub] : []) : [old]))
  return subs.length ? { ...shape, subs } : null
}

/** Move anchor `node` of outline `at` by (dx, dy). Its two handles travel with it. */
export function moveNode(shape: Shape, at: number, node: number, dx: number, dy: number): Shape {
  const sub = copy(shape.subs[at])
  const shift = (seg: Seg | undefined, first: boolean) => {
    if (!seg?.c) return
    seg.c[first ? 0 : 2] += dx
    seg.c[first ? 1 : 3] += dy
  }
  const last = sub.segs.length - 1
  if (node === 0) {
    sub.start = [sub.start[0] + dx, sub.start[1] + dy]
    shift(sub.segs[0], true)
    if (returns(shape.subs[at])) {
      sub.segs[last].to = [...sub.start]
      shift(sub.segs[last], false)
    }
  } else {
    const seg = sub.segs[node - 1]
    seg.to = [seg.to[0] + dx, seg.to[1] + dy]
    shift(seg, false)
    shift(sub.segs[node], true)
  }
  return withSub(shape, at, sub)!
}

/** Put one control handle of piece `seg` at `to`. `which` is 0 for the handle at the piece's start. */
export function moveHandle(shape: Shape, at: number, seg: number, which: number, to: Point): Shape {
  const sub = copy(shape.subs[at])
  const c = sub.segs[seg].c
  if (c) {
    c[which * 2] = to[0]
    c[which * 2 + 1] = to[1]
  }
  return withSub(shape, at, sub)!
}

/** Join two neighbouring pieces into one that skips the anchor between them. */
const joined = (from: Point, first: Seg, second: Seg): Seg => {
  if (!first.c && !second.c) return { to: second.to }
  const c1 = first.c ? [first.c[0], first.c[1]] : from
  const c2 = second.c ? [second.c[2], second.c[3]] : second.to
  return { c: [c1[0], c1[1], c2[0], c2[1]], to: second.to }
}

/** Remove anchor `node` of outline `at`. An outline left with fewer than three anchors goes too. */
export function removeNode(shape: Shape, at: number, node: number): Shape | null {
  const old = shape.subs[at]
  if (anchorsOf(old).length <= 3) return withSub(shape, at, null)
  const sub = copy(old)
  const last = sub.segs.length - 1
  if (node === 0) {
    const [first] = sub.segs.splice(0, 1)
    if (returns(old)) {
      const before = sub.segs.length > 1 ? sub.segs[sub.segs.length - 2].to : first.to
      sub.segs[sub.segs.length - 1] = joined(before, sub.segs[sub.segs.length - 1], first)
    }
    sub.start = [...first.to]
  } else if (node - 1 === last) {
    sub.segs.pop()
  } else {
    const from = node === 1 ? sub.start : sub.segs[node - 2].to
    sub.segs.splice(node - 1, 2, joined(from, sub.segs[node - 1], sub.segs[node]))
  }
  return withSub(shape, at, sub)
}

/** Move a circle or ellipse by (dx, dy). */
export function moveRound(shape: Shape, dx: number, dy: number): Shape {
  return shape.round ? { ...shape, round: { ...shape.round, cx: shape.round.cx + dx, cy: shape.round.cy + dy } } : shape
}
