import { useEffect, useRef, useState } from "react"
import type { Recipe, SettingKey, Work } from "./api"
import { downloadUrl } from "./api"
import { TOOLS, type Tool } from "./tools"

const SLIDERS: { key: SettingKey; label: string; hint: string; min: number; max: number; step: number; fallback: number }[] = [
  { key: "max_colors", label: "Colours", hint: "The most colours to find.", min: 2, max: 24, step: 1, fallback: 12 },
  { key: "detail", label: "Simplify", hint: "Merges small, faint patches into what surrounds them.", min: 0, max: 25, step: 1, fallback: 8 },
  { key: "tolerance", label: "Curve tolerance", hint: "How far a curve may stray, in pixels.", min: 0.1, max: 1, step: 0.05, fallback: 0.5 },
  { key: "trim_edge", label: "Trim edge", hint: "Shaves a pale rim off the cut-out, in pixels.", min: 0, max: 3, step: 0.5, fallback: 0 },
]

/** A palette swatch that opens the colour picker. `onPick` fires once, when the picker closes on a new colour. */
function Swatch({ hex, disabled, onPick }: { hex: string; disabled: boolean; onPick: (hex: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const pick = useRef(onPick)
  useEffect(() => { pick.current = onPick })
  useEffect(() => {
    const element = input.current
    if (!element) return
    const chosen = () => { if (element.value.toLowerCase() !== hex.toLowerCase()) pick.current(element.value) }
    element.addEventListener("change", chosen)
    return () => element.removeEventListener("change", chosen)
  }, [hex])
  return (
    <label className="swatch" style={{ background: hex }} title="Show this colour as another">
      <input ref={input} type="color" defaultValue={hex} key={hex} disabled={disabled} aria-label={`Change ${hex}`} />
    </label>
  )
}

interface PanelProps {
  work: Work
  tool: Tool
  busy: boolean
  /** A trace is running: marks can still be added and removed, sliders wait. */
  tracing: boolean
  pendingName: number[] | null
  onRecipe: (recipe: Recipe) => void
  onName: (name: string | null) => void
}

const change = (now: number, first: number) => {
  if (!first || now === first) return null
  const percent = Math.round(((now - first) / first) * 100)
  return `${percent > 0 ? "+" : "−"}${Math.abs(percent)}%`
}

export function Panel({ work, tool, busy, pendingName, onRecipe, onName, ...rest }: PanelProps) {
  const { recipe, report } = work
  const waiting = busy || rest.tracing
  // Slider positions not yet saved. They belong to one build and are dropped when the next arrives.
  const [draft, setDraft] = useState<{ of: Work["report"]; values: Record<string, number> }>({ of: report, values: {} })
  const values = draft.of === report ? draft.values : {}
  const setValues = (next: Record<string, number>) => setDraft({ of: report, values: next })
  const [name, setName] = useState("")

  const fixed = (recipe.palette ?? []).length > 0
  const colours = Object.entries(report.palette).sort((a, b) => b[1].nodes - a[1].nodes)
  // With `recolor`, a colour is shown as another. `behind` gives the palette colours a shown colour stands for.
  const shownAs = (hex: string) => (recipe.recolor ?? {})[hex] ?? hex
  const listed = fixed ? recipe.palette! : colours.map(([hex]) => hex)
  const behind = (hex: string) => listed.filter((colour) => shownAs(colour).toLowerCase() === hex.toLowerCase())
  const recolor = (hex: string, to: string) => {
    const next = { ...(recipe.recolor ?? {}) }
    for (const colour of behind(hex)) next[colour] = to
    onRecipe({ ...recipe, palette: listed, recolor: next })
  }
  const removeColour = (hex: string) => {
    const gone = behind(hex)
    const next = Object.fromEntries(Object.entries(recipe.recolor ?? {}).filter(([colour]) => !gone.includes(colour)))
    onRecipe({ ...recipe, palette: listed.filter((colour) => !gone.includes(colour)), recolor: next })
  }
  const commit = (key: SettingKey) => {
    if (values[key] === undefined) return
    onRecipe({ ...recipe, settings: { ...recipe.settings, [key]: values[key] } })
  }
  const without = <T,>(list: T[] | undefined, index: number) => (list ?? []).filter((_, i) => i !== index)
  const nodeChange = change(report.nodes, report.first.nodes)

  return (
    <aside className="panel">
      <section className="totals">
        <div className="total-main">
          <span className="figure">{report.nodes.toLocaleString()}</span>
          <span className="label">nodes{nodeChange && <em>{nodeChange}</em>}</span>
        </div>
        <div className="meter" title={`First trace: ${report.first.nodes.toLocaleString()} nodes`}>
          <span style={{ width: `${Math.min(100, (report.nodes / Math.max(report.first.nodes, 1)) * 100)}%` }} />
        </div>
        <p className="quiet">First trace {report.first.nodes.toLocaleString()}</p>
        <dl>
          <div><dt>Shapes</dt><dd>{report.paths + report.shapes}</dd></div>
          <div><dt>Size</dt><dd>{(report.bytes / 1024).toFixed(1)} KB</dd></div>
          <div><dt>Likeness</dt><dd>{report.ssim.toFixed(3)}</dd></div>
          <div><dt>Colours</dt><dd>{colours.length}</dd></div>
        </dl>
      </section>

      <section>
        <h2>Simplify</h2>
        {report.edited && <p className="notice">This SVG has edits made by hand. Tracing again replaces them; Undo brings them back.</p>}
        {SLIDERS.map(({ key, label, hint, min, max, step, fallback }) => {
          const saved = recipe.settings?.[key] ?? fallback
          const value = values[key] ?? saved
          const off = key === "max_colors" && fixed
          return (
            <label key={key} className={`slider${off ? " is-off" : ""}`}>
              <span className="slider-top"><span>{label}</span><output>{off ? "fixed" : value}</output></span>
              <input type="range" style={{ ["--fill" as string]: `${((value - min) / (Math.max(max, saved) - min)) * 100}%` }} min={min} max={Math.max(max, saved)} step={step} value={value} disabled={waiting || off}
                onChange={(event) => setValues({ ...values, [key]: Number(event.target.value) })}
                onPointerUp={() => commit(key)} onKeyUp={() => commit(key)} />
              <span className="quiet">{off ? "The palette below is fixed. Reset it to search again." : hint}</span>
            </label>
          )
        })}
      </section>

      <section>
        <h2>Palette
          {fixed && <button type="button" className="link" onClick={() => onRecipe({ ...recipe, palette: [], recolor: {} })}>Reset</button>}
        </h2>
        <ul className="palette">
          {colours.map(([hex, cost]) => (
            <li key={hex} style={{ ["--share" as string]: `${(cost.nodes / Math.max(report.nodes, 1)) * 100}%` }}>
              <Swatch hex={hex} disabled={waiting} onPick={(to) => recolor(hex, to)} />
              <code>{hex}</code>
              <span className="cost">{cost.shapes} shapes · {cost.nodes} nodes</span>
              <button type="button" className="remove" disabled={waiting || colours.length < 2} aria-label={`Remove ${hex}`}
                onClick={() => removeColour(hex)}>×</button>
            </li>
          ))}
        </ul>
        <p className="quiet">Click a swatch to show that colour as another, for a darker outline say. Removing a colour hands its areas to the nearest colour left.</p>
      </section>

      <section>
        <h2>Marks</h2>
        <p className="quiet"><b>{TOOLS.find((t) => t.id === tool)?.label}.</b> {TOOLS.find((t) => t.id === tool)?.how}</p>
        {pendingName && (
          <form className="name-form" onSubmit={(event) => { event.preventDefault(); if (name.trim()) { onName(name.trim()); setName("") } }}>
            <input autoFocus value={name} onChange={(event) => setName(event.target.value)}
              placeholder={`Name for the shape at ${pendingName.join(", ")}`} aria-label="Layer name" />
            <button type="submit" className="button">Add</button>
            <button type="button" className="link" onClick={() => { onName(null); setName("") }}>Cancel</button>
          </form>
        )}
        <ul className="marks-list">
          {(recipe.keep ?? []).map((entry, index) => (
            <li key={`k${index}`}><span className="tag tag-keep">keep</span><code>{entry.box.join(", ")}</code>
              <button type="button" className="remove" aria-label="Remove" onClick={() => onRecipe({ ...recipe, keep: without(recipe.keep, index) })}>×</button></li>
          ))}
          {(recipe.flatten ?? []).map((entry, index) => (
            <li key={`f${index}`}><span className="tag tag-flatten">smooth</span><code>{entry.box.join(", ")}</code>
              <button type="button" className="remove" aria-label="Remove" onClick={() => onRecipe({ ...recipe, flatten: without(recipe.flatten, index) })}>×</button></li>
          ))}
          {(recipe.drop ?? []).map((entry, index) => (
            <li key={`d${index}`}><span className="tag tag-drop">drop</span><code>{entry.at.join(", ")}</code>
              <button type="button" className="remove" aria-label="Remove" onClick={() => onRecipe({ ...recipe, drop: without(recipe.drop, index) })}>×</button></li>
          ))}
          {(recipe.names ?? []).map((entry, index) => (
            <li key={`n${index}`}><span className="tag">name</span><code>{entry.name}</code>
              <button type="button" className="remove" aria-label="Remove" onClick={() => onRecipe({ ...recipe, names: without(recipe.names, index) })}>×</button></li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Download</h2>
        <div className="downloads">
          <a className="button primary" href={downloadUrl(work.name, "svg")}>SVG</a>
          <a className="button" href={downloadUrl(work.name, "png")}>PNG</a>
          <a className="button" href={downloadUrl(work.name, "webp")}>WebP</a>
        </div>
        <p className="quiet">PNG and WebP are the picture as traced from, cut-out included.</p>
      </section>
    </aside>
  )
}
