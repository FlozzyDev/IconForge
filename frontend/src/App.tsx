import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import * as api from "./api"
import type { InputImage, Model, Recipe, Work, WorkSummary } from "./api"
import { Chat } from "./Chat"
import { Panel } from "./Panel"
import { Rail } from "./Rail"
import { Stage } from "./Stage"
import type { Tool } from "./tools"
import { readDrawing, writeDrawing, type Shape } from "./svg"

const RETRACE = "Tracing again"

export default function App() {
  const [works, setWorks] = useState<WorkSummary[]>([])
  const [inputs, setInputs] = useState<InputImage[]>([])
  const [models, setModels] = useState<Model[]>([])
  const [work, setWork] = useState<Work | null>(null)
  const [cutout, setCutout] = useState<string | null>(null)
  const [tool, setTool] = useState<Tool>("compare")
  const [showPoints, setShowPoints] = useState(true)
  const [showMarks, setShowMarks] = useState(true)
  const [outlines, setOutlines] = useState(false)
  const [pendingName, setPendingName] = useState<number[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [stamp, setStamp] = useState(0)
  const [model, setModel] = useState("")
  const [asking, setAsking] = useState(false)
  const [claudeFound, setClaudeFound] = useState(false)
  const [autoPolish, setAutoPolish] = useState(() => localStorage.getItem("iconforge.polish") !== "off")
  const [polish, setPolish] = useState<string | null>(null)
  const polished = useCallback(() => setPolish(null), [])

  const run = useCallback(async (what: string, task: () => Promise<Work | null | void>) => {
    setBusy(what)
    setProblem(null)
    try {
      const result = await task()
      if (result !== undefined) setWork(result)
      setWorks(await api.listWork())
      setStamp((value) => value + 1)
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(null)
    }
  }, [])

  useEffect(() => {
    api.listInput().then(setInputs).catch(() => {})
    api.options().then((found) => { setModels(found.cutouts); setModel(found.assistant_model); setClaudeFound(found.assistant_found) }).catch(() => {})
    api.listWork().then((found) => {
      setWorks(found)
      if (found.length) api.readWork(found[0].name).then(setWork).catch(() => {})
    }).catch((error) => setProblem(String(error.message ?? error)))
  }, [])

  const drawing = useMemo(() => (work ? readDrawing(work.svg) : null), [work])
  // Shapes changed by hand and not saved yet, with the steps Ctrl+Z goes back over. They belong to one build.
  const [draft, setDraft] = useState<{ of: Work; shapes: Shape[]; past: Shape[][] } | null>(null)
  const edits = draft && draft.of === work ? draft : null
  const editShapes = useCallback((shapes: Shape[], fresh: boolean) => {
    if (!work || !drawing) return
    setDraft((old) => {
      const base = old && old.of === work ? old : { of: work, shapes: drawing.shapes, past: [] }
      return { of: work, shapes, past: fresh ? [...base.past, base.shapes].slice(-200) : base.past }
    })
  }, [work, drawing])
  const stepBack = useCallback(() => {
    setDraft((old) => (old && old.past.length > 1 ? { ...old, shapes: old.past[old.past.length - 1], past: old.past.slice(0, -1) } : null))
  }, [])

  // A recipe change shows at once and is traced in turn: one trace runs at a time, and changes made
  // while it runs go out together in the next one, always built on the latest recipe.
  const asked = useRef<{ name: string; recipe: Recipe } | null>(null)
  const tracing = useRef(false)
  const [wanted, setWanted] = useState<{ of: Work; recipe: Recipe } | null>(null)
  const shown = useMemo(
    () => (work && wanted && wanted.of === work ? { ...work, recipe: wanted.recipe } : work),
    [work, wanted]
  )
  const save = (recipe: Recipe) => {
    if (!work || asking || (busy !== null && busy !== RETRACE)) return
    asked.current = { name: work.name, recipe }
    setWanted({ of: work, recipe })
    if (tracing.current) return
    tracing.current = true
    run(RETRACE, async () => {
      let result: Work | undefined
      try {
        for (;;) {
          const next = asked.current
          if (!next) break
          result = await api.saveRecipe(next.name, next.recipe)
          if (asked.current === next) break
          setWork(result)
          setWanted({ of: result, recipe: asked.current!.recipe })
        }
      } catch (error) {
        setWanted(null)  // back to the recipe the server still has
        throw error
      } finally {
        tracing.current = false
        asked.current = null
      }
      return result
    })
  }

  const pickTool = useCallback((next: Tool) => { setTool(next); setPendingName(null) }, [])

  return (
    <div className="app">
      <header className="top">
        <h1>
          <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M6 25C6 12 13 7 26 7" /><rect x="2.5" y="21.5" width="7" height="7" rx="1.5" /><rect x="22.5" y="3.5" width="7" height="7" rx="1.5" />
          </svg>
          IconForge
        </h1>
        <p>Picture in, clean SVG out</p>
        <span className={`status${busy || asking ? " is-busy" : ""}`} role="status">{busy ? `${busy}…` : asking ? "Claude Code is working…" : "Ready"}</span>
      </header>

      <Rail
        works={works} current={work?.name ?? null} inputs={inputs} models={models} cutout={cutout}
        busy={busy !== null || asking} stamp={stamp}
        onOpen={(name) => run("Opening", () => api.readWork(name))}
        onDelete={(name) => run("Removing", async () => {
          await api.deleteWork(name)
          return work?.name === name ? null : undefined
        })}
        onCutout={setCutout}
        polish={autoPolish && claudeFound} canPolish={claudeFound}
        onPolish={(on) => { setAutoPolish(on); localStorage.setItem("iconforge.polish", on ? "on" : "off") }}
        onStart={(filename) => run(cutout ? "Removing background and tracing" : "Tracing", async () => {
          const started = await api.startWork(filename, cutout)
          if (autoPolish && claudeFound) setPolish(started.name)
          return started
        })}
        onUpload={(files) => run("Uploading", async () => {
          for (const file of Array.from(files)) await api.upload(file)
          setInputs(await api.listInput())
        })}
      />

      <main className="work-area">
        {problem && <p className="problem" role="alert">{problem}</p>}
        {work && drawing ? (
          <>
            <div className="canvas">
              <Stage
                drawing={drawing} shapes={edits?.shapes ?? drawing.shapes} source={api.sourceUrl(work.name, stamp)}
                recipe={shown!.recipe} tool={tool} showPoints={showPoints} showMarks={showMarks} outlines={outlines}
                unsaved={edits !== null} busy={busy !== null || asking} onTool={pickTool}
                onShapes={editShapes} onStepBack={stepBack} onDiscard={() => setDraft(null)}
                onSave={() => edits && run("Saving", () => api.saveSvg(work.name, writeDrawing(drawing.width, drawing.height, edits.shapes)))}
                onBox={(part, box) => save({ ...shown!.recipe, [part]: [...(shown!.recipe[part] ?? []), { box }] })}
                onPoint={(at) => {
                  if (tool === "drop") save({ ...shown!.recipe, drop: [...(shown!.recipe.drop ?? []), { at }] })
                  else setPendingName(at)
                }}
              />
              <p className="canvas-title">{work.name}<span> {drawing.width} × {drawing.height}</span></p>
              <div className="canvas-view">
                <button type="button" disabled={busy !== null || asking || work.undo === 0}
                  onClick={() => run("Undoing", () => api.undoWork(work.name))}>Undo{work.undo > 0 && <span> {work.undo}</span>}</button>
                <button type="button" aria-pressed={showPoints} onClick={() => setShowPoints(!showPoints)}>Points</button>
                <button type="button" aria-pressed={showMarks} onClick={() => setShowMarks(!showMarks)}>Marks</button>
                <button type="button" aria-pressed={outlines} onClick={() => setOutlines(!outlines)}>Outlines</button>
              </div>
            </div>
            <Chat name={work.name} model={model} polish={polish} onPolished={polished} onWorking={setAsking}
              onBuilt={() => { api.readWork(work.name).then(setWork).catch(() => {}); api.listWork().then(setWorks).catch(() => {}); setStamp((v) => v + 1) }} />
          </>
        ) : (
          <div className="empty">
            <h2>Pick a picture to trace</h2>
            <p>Choose one from the input folder on the left, or upload your own. Flat artwork, logos and
              illustrations work best; photographs do not become clean vectors.</p>
          </div>
        )}
      </main>

      {work && (
        <Panel
          work={shown!} tool={tool} busy={asking || edits !== null || (busy !== null && busy !== RETRACE)} tracing={busy === RETRACE} pendingName={pendingName}
          onRecipe={save}
          onName={(name) => {
            if (name && pendingName) save({ ...shown!.recipe, names: [...(shown!.recipe.names ?? []), { at: pendingName, name }] })
            setPendingName(null)
          }}
        />
      )}
    </div>
  )
}
