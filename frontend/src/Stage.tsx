import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { Recipe } from "./api"
import { moveHandle, moveNode, moveRound, removeNode } from "./edit"
import { anchorsOf, handlesOf, pathD, roundPoints, type Drawing, type Point, type Shape } from "./svg"
import { TOOLS, type Tool } from "./tools"

interface StageProps {
  drawing: Drawing
  /** The shapes to show: the saved ones, or the ones being edited. */
  shapes: Shape[]
  source: string
  recipe: Recipe
  tool: Tool
  showPoints: boolean
  showMarks: boolean
  outlines: boolean
  /** True when `shapes` has edits that are not saved yet. */
  unsaved: boolean
  busy: boolean
  onTool: (tool: Tool) => void
  onBox: (part: "keep" | "flatten", box: number[]) => void
  onPoint: (at: number[]) => void
  /** New shapes after an edit. `fresh` starts a step that Ctrl+Z goes back over. */
  onShapes: (shapes: Shape[], fresh: boolean) => void
  onStepBack: () => void
  onSave: () => void
  onDiscard: () => void
}

interface View { s: number; x: number; y: number }
interface Picked { shape: number; sub?: number; node?: number }
type Drag =
  | { mode: "pan"; from: Point; view: View }
  | { mode: "tool"; from: Point; to: Point }
  | { mode: "node"; last: Point; moved: boolean }
  | { mode: "handle"; sub: number; seg: number; which: number; moved: boolean }

const MARGIN = 56
const CLOSEST = 80
const FARTHEST = 0.1
const round = (value: number) => Math.round(value * 10) / 10
const typing = (event: KeyboardEvent) => event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
const numbers = (text: string | undefined) => (text ?? "").split(",").map(Number)

function drawn(shape: Shape, index: number) {
  if (shape.kind === "path") {
    return <path key={index} data-shape={index} fill={shape.fill} fillRule={shape.evenodd ? "evenodd" : undefined} d={pathD(shape.subs)} />
  }
  const { cx, cy, rx, ry, turn } = shape.round!
  if (shape.kind === "circle") return <circle key={index} data-shape={index} fill={shape.fill} cx={cx} cy={cy} r={rx} />
  return <ellipse key={index} data-shape={index} fill={shape.fill} cx={cx} cy={cy} rx={rx} ry={ry}
    transform={turn ? `rotate(${turn} ${cx} ${cy})` : undefined} />
}

export function Stage(props: StageProps) {
  const { drawing, shapes, source, recipe, tool, showPoints, outlines, onTool, onBox, onPoint, onShapes, onStepBack } = props
  const wrap = useRef<HTMLDivElement>(null)
  const fitted = useRef(true)
  const space = useRef(false)
  const [view, setView] = useState<View>({ s: 1, x: 0, y: 0 })
  const [split, setSplit] = useState(0.5)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [chosen, setChosen] = useState<Picked | null>(null)
  const { width, height } = drawing
  const editing = tool === "edit"
  // A selection only means something while its shape, outline and point still exist.
  const picked = useMemo(() => {
    const shape = chosen && editing ? shapes[chosen.shape] : undefined
    if (!chosen || !shape) return null
    const sub = chosen.sub !== undefined ? shape.subs[chosen.sub] : undefined
    if (!sub || chosen.node === undefined || chosen.node >= anchorsOf(sub).length) return { shape: chosen.shape }
    return chosen
  }, [chosen, editing, shapes])

  const fit = useCallback(() => {
    const box = wrap.current?.getBoundingClientRect()
    if (!box) return
    const margin = Math.min(MARGIN, box.width * 0.08)
    const s = Math.max(FARTHEST, Math.min((box.width - 2 * margin) / width, (box.height - 2 * margin) / height))
    fitted.current = true
    setView({ s, x: (box.width - width * s) / 2, y: (box.height - height * s) / 2 })
  }, [width, height])

  /** Zoom by `factor`, keeping the point under (cx, cy) where it is. Without a point, the middle. */
  const zoom = useCallback((factor: number, cx?: number, cy?: number) => {
    const box = wrap.current?.getBoundingClientRect()
    if (!box) return
    const px = cx ?? box.width / 2
    const py = cy ?? box.height / 2
    fitted.current = false
    setView((now) => {
      const s = Math.min(Math.max(now.s * factor, FARTHEST), CLOSEST)
      const by = s / now.s
      return { s, x: px - (px - now.x) * by, y: py - (py - now.y) * by }
    })
  }, [])

  const replace = useCallback((index: number, next: Shape | null, fresh: boolean) => {
    onShapes(shapes.flatMap((old, i) => (i === index ? (next ? [next] : []) : [old])), fresh)
  }, [shapes, onShapes])

  const remove = useCallback(() => {
    if (!picked) return
    const shape = shapes[picked.shape]
    const pointed = picked.sub !== undefined && picked.node !== undefined
    const next = pointed ? removeNode(shape, picked.sub!, picked.node!) : null
    replace(picked.shape, next, true)
    setChosen(next ? { shape: picked.shape } : null)
  }, [picked, shapes, replace])

  // Fit when the picture or the space for it changes, until the person zooms by hand.
  useEffect(() => {
    const element = wrap.current
    if (!element) return
    fitted.current = true
    const watcher = new ResizeObserver(() => { if (fitted.current) fit() })
    watcher.observe(element)
    return () => watcher.disconnect()
  }, [fit])

  useEffect(() => {
    const element = wrap.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = element.getBoundingClientRect()
      zoom(Math.exp(-event.deltaY * 0.0015), event.clientX - box.left, event.clientY - box.top)
    }
    element.addEventListener("wheel", wheel, { passive: false })
    return () => element.removeEventListener("wheel", wheel)
  }, [zoom])

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (typing(event)) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && editing) { event.preventDefault(); onStepBack(); return }
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === " ") { space.current = true; event.preventDefault(); return }
      if (editing && (event.key === "Delete" || event.key === "Backspace")) { event.preventDefault(); remove(); return }
      if (editing && event.key === "Escape") { setChosen(null); return }
      const found = TOOLS.find((entry) => entry.key.toLowerCase() === event.key.toLowerCase())
      if (found) onTool(found.id)
      else if (event.key === "0") fit()
      else if (event.key === "=" || event.key === "+") zoom(1.4)
      else if (event.key === "-") zoom(1 / 1.4)
    }
    const up = (event: KeyboardEvent) => { if (event.key === " ") space.current = false }
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up) }
  }, [fit, zoom, onTool, editing, remove, onStepBack])

  const onScreen = (event: React.PointerEvent): Point => {
    const box = wrap.current!.getBoundingClientRect()
    return [event.clientX - box.left, event.clientY - box.top]
  }
  const onPicture = (event: React.PointerEvent): Point => {
    const [sx, sy] = onScreen(event)
    const x = (sx - view.x) / view.s
    const y = (sy - view.y) / view.s
    return [Math.min(Math.max(x, 0), width), Math.min(Math.max(y, 0), height)]
  }

  const down = (event: React.PointerEvent) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    if (tool === "pan" || event.button === 1 || space.current) {
      setDrag({ mode: "pan", from: onScreen(event), view })
      return
    }
    const at = onPicture(event)
    if (editing) {
      const data = (event.target as SVGElement).dataset
      if (data.node && picked) {
        const [sub, node] = numbers(data.node)
        setChosen({ shape: picked.shape, sub, node })
        setDrag({ mode: "node", last: at, moved: false })
      } else if (data.handle && picked) {
        const [sub, seg, which] = numbers(data.handle)
        setDrag({ mode: "handle", sub, seg, which, moved: false })
      } else if (data.shape !== undefined) {
        const shape = Number(data.shape)
        setChosen({ shape })
        if (shapes[shape].round) setDrag({ mode: "node", last: at, moved: false })
      } else {
        setChosen(null)
      }
      return
    }
    if (tool === "compare") setSplit(at[0] / width)
    setDrag({ mode: "tool", from: at, to: at })
  }
  const move = (event: React.PointerEvent) => {
    if (!drag) return
    if (drag.mode === "pan") {
      const [sx, sy] = onScreen(event)
      fitted.current = false
      setView({ s: drag.view.s, x: drag.view.x + sx - drag.from[0], y: drag.view.y + sy - drag.from[1] })
      return
    }
    const at = onPicture(event)
    if (drag.mode === "tool") {
      if (tool === "compare") setSplit(at[0] / width)
      setDrag({ mode: "tool", from: drag.from, to: at })
      return
    }
    if (!picked) return
    const shape = shapes[picked.shape]
    if (drag.mode === "handle") {
      replace(picked.shape, moveHandle(shape, drag.sub, drag.seg, drag.which, at), !drag.moved)
      setDrag({ ...drag, moved: true })
      return
    }
    const dx = at[0] - drag.last[0]
    const dy = at[1] - drag.last[1]
    if (!dx && !dy) return
    const next = shape.round ? moveRound(shape, dx, dy)
      : picked.sub !== undefined && picked.node !== undefined ? moveNode(shape, picked.sub, picked.node, dx, dy) : shape
    replace(picked.shape, next, !drag.moved)
    setDrag({ mode: "node", last: at, moved: true })
  }
  const up = () => {
    if (!drag) return
    setDrag(null)
    if (drag.mode !== "tool") return
    const { from, to } = drag
    if (tool === "keep" || tool === "flatten") {
      const box = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1])]
      if (box[2] - box[0] >= 2 && box[3] - box[1] >= 2) onBox(tool, box.map(round))
    } else if (tool === "drop" || tool === "name") {
      onPoint(to.map(round))
    }
  }

  const px = 1 / view.s
  const cut = editing ? 0 : split * width
  const drawnShapes = useMemo(() => shapes.map(drawn), [shapes])
  const points = useMemo(() => {
    const subs = shapes.flatMap((shape) => shape.subs)
    const handles = subs.flatMap(handlesOf)
    const anchors = [...subs.flatMap(anchorsOf), ...shapes.flatMap((shape) => (shape.round ? roundPoints(shape.round) : []))]
    return (
      <g className="points">
        {handles.map(([x1, y1, x2, y2], index) => <line key={index} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={px} />)}
        {handles.map(([, , x, y], index) => <circle key={index} cx={x} cy={y} r={2 * px} strokeWidth={px} />)}
        {anchors.map(([x, y], index) => (
          <rect key={index} x={x - 3 * px} y={y - 3 * px} width={6 * px} height={6 * px} strokeWidth={1.25 * px} />
        ))}
      </g>
    )
  }, [shapes, px])
  const box = drag?.mode === "tool" && (tool === "keep" || tool === "flatten") ? drag : null
  const target = picked ? shapes[picked.shape] : null

  return (
    <div ref={wrap} className={`viewport tool-${tool}${drag?.mode === "pan" ? " is-panning" : ""}`}>
      <svg className="stage" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)} onLostPointerCapture={() => setDrag(null)}
        role="img" aria-label="The picture on the left of the divider, the traced SVG on the right">
        <defs>
          <pattern id="checker" width={16 * px} height={16 * px} patternUnits="userSpaceOnUse">
            <rect className="check-a" width={16 * px} height={16 * px} />
            <rect className="check-b" width={8 * px} height={8 * px} />
            <rect className="check-b" x={8 * px} y={8 * px} width={8 * px} height={8 * px} />
          </pattern>
          <clipPath id="left-of-cut"><rect x={0} y={0} width={cut} height={height} /></clipPath>
          <clipPath id="right-of-cut"><rect x={cut} y={0} width={width - cut} height={height} /></clipPath>
        </defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.s})`}>
          <rect className="artboard" width={width} height={height} fill="url(#checker)" />
          <image href={source} width={width} height={height} clipPath="url(#left-of-cut)"
            style={{ imageRendering: view.s > 3 ? "pixelated" : "auto" }} />
          <g clipPath="url(#right-of-cut)">
            <g className={outlines ? "as-outlines" : undefined}>{drawnShapes}</g>
            {showPoints && !editing && points}
          </g>
          {target && picked && (
            <g className="picked">
              {target.kind === "path"
                ? <path className="picked-edge" d={pathD(target.subs)} strokeWidth={1.5 * px} />
                : <ellipse className="picked-edge" cx={target.round!.cx} cy={target.round!.cy} rx={target.round!.rx} ry={target.round!.ry}
                    strokeWidth={1.5 * px} transform={target.round!.turn ? `rotate(${target.round!.turn} ${target.round!.cx} ${target.round!.cy})` : undefined} />}
              {target.subs.map((sub, at) => handlesOf(sub).map(([x1, y1, x2, y2, seg, which]) => (
                <g key={`${at},${seg},${which}`}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={px} />
                  <circle data-handle={`${at},${seg},${which}`} cx={x2} cy={y2} r={3.5 * px} strokeWidth={px} />
                </g>
              )))}
              {target.subs.map((sub, at) => anchorsOf(sub).map(([x, y], node) => (
                <rect key={`${at},${node}`} data-node={`${at},${node}`}
                  className={picked.sub === at && picked.node === node ? "is-picked" : undefined}
                  x={x - 4 * px} y={y - 4 * px} width={8 * px} height={8 * px} strokeWidth={1.25 * px} />
              )))}
            </g>
          )}
          {!editing && (props.showMarks || tool === "keep" || tool === "flatten" || tool === "drop" || tool === "name") && (
            <g className="marks" fontSize={11 * px}>
              {(recipe.keep ?? []).map(({ box: kept }, index) => (
                <rect key={`k${index}`} className="mark-keep" x={kept[0]} y={kept[1]} width={kept[2] - kept[0]} height={kept[3] - kept[1]}
                  strokeWidth={1.5 * px} strokeDasharray={`${4 * px} ${3 * px}`} />
              ))}
              {(recipe.flatten ?? []).map(({ box: flat }, index) => (
                <rect key={`f${index}`} className="mark-flatten" x={flat[0]} y={flat[1]} width={flat[2] - flat[0]} height={flat[3] - flat[1]}
                  strokeWidth={1.5 * px} strokeDasharray={`${1.5 * px} ${3 * px}`} />
              ))}
              {(recipe.drop ?? []).map(({ at }, index) => (
                <path key={`d${index}`} className="mark-drop" strokeWidth={2 * px}
                  d={`M${at[0] - 5 * px} ${at[1] - 5 * px}L${at[0] + 5 * px} ${at[1] + 5 * px}M${at[0] + 5 * px} ${at[1] - 5 * px}L${at[0] - 5 * px} ${at[1] + 5 * px}`} />
              ))}
              {(recipe.names ?? []).map(({ at, name }, index) => (
                <g key={`n${index}`} className="mark-name">
                  <circle cx={at[0]} cy={at[1]} r={3 * px} strokeWidth={1.5 * px} />
                  <text x={at[0] + 6 * px} y={at[1] + 4 * px} strokeWidth={3 * px}>{name}</text>
                </g>
              ))}
              {box && (
                <rect className={tool === "flatten" ? "mark-flatten" : "mark-keep"} x={Math.min(box.from[0], box.to[0])} y={Math.min(box.from[1], box.to[1])}
                  width={Math.abs(box.to[0] - box.from[0])} height={Math.abs(box.to[1] - box.from[1])} strokeWidth={1.5 * px} />
              )}
            </g>
          )}
          {!editing && (
            <g className="divider" fontSize={10 * px}>
              <text x={cut - 10 * px} y={-10 * px} textAnchor="end">PICTURE</text>
              <text x={cut + 10 * px} y={-10 * px}>SVG</text>
              <line x1={cut} y1={-22 * px} x2={cut} y2={height + 22 * px} strokeWidth={1.5 * px} />
              <rect x={cut - 5 * px} y={height / 2 - 16 * px} width={10 * px} height={32 * px} rx={5 * px} />
            </g>
          )}
        </g>
      </svg>

      <div className="toolbar" role="group" aria-label="Tool">
        {TOOLS.map(({ id, label, key, icon }) => (
          <button key={id} type="button" aria-pressed={tool === id} aria-label={label} title={`${label} (${key})`} onClick={() => onTool(id)}>
            <svg viewBox="0 0 18 18" aria-hidden="true"><path d={icon} /></svg>
          </button>
        ))}
      </div>
      <div className="zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom out" title="Zoom out (-)" onClick={() => zoom(1 / 1.4)}>−</button>
        <output>{Math.round(view.s * 100)}%</output>
        <button type="button" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoom(1.4)}>+</button>
        <button type="button" className="zoom-fit" title="Fit (0)" onClick={fit}>Fit</button>
      </div>
      {(editing || props.unsaved) && (
        <div className="editbar">
          {target && picked ? (
            <>
              <label className="fill" title="Fill colour">
                <input type="color" value={target.fill} aria-label="Fill colour"
                  onChange={(event) => replace(picked.shape, { ...target, fill: event.target.value }, true)} />
                <code>{target.fill}</code>
              </label>
              <button type="button" onClick={remove}>{picked.node !== undefined ? "Delete point" : "Delete shape"}</button>
            </>
          ) : (
            <span className="quiet">{editing ? "Click a shape to edit it" : "Edits not saved"}</span>
          )}
          {props.unsaved && (
            <>
              <button type="button" onClick={props.onDiscard}>Discard</button>
              <button type="button" className="save" disabled={props.busy} onClick={props.onSave}>Save edits</button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
