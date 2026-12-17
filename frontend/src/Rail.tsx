import { useRef } from "react"
import type { InputImage, Model, WorkSummary } from "./api"
import { inputUrl, sourceUrl } from "./api"

interface RailProps {
  works: WorkSummary[]
  current: string | null
  inputs: InputImage[]
  models: Model[]
  cutout: string | null
  polish: boolean
  canPolish: boolean
  onPolish: (on: boolean) => void
  busy: boolean
  stamp: number
  onOpen: (name: string) => void
  onDelete: (name: string) => void
  onCutout: (model: string | null) => void
  onStart: (filename: string) => void
  onUpload: (files: FileList) => void
}

export function Rail(props: RailProps) {
  const picker = useRef<HTMLInputElement>(null)
  const choices = [{ id: null as string | null, label: "Off", note: "Trace the picture as it is." }, ...props.models]
  const chosen = choices.find((choice) => choice.id === props.cutout)

  return (
    <aside className="rail">
      <section>
        <h2>Traced <span className="count">{props.works.length}</span></h2>
        {props.works.length === 0 && <p className="quiet">Nothing yet. Pick a picture below.</p>}
        <ul className="works">
          {props.works.map((work) => (
            <li key={work.name} className={work.name === props.current ? "is-current" : undefined}>
              <button type="button" className="work" disabled={props.busy} onClick={() => props.onOpen(work.name)}>
                <img src={sourceUrl(work.name, props.stamp)} alt="" />
                <span className="work-name">{work.name}</span>
                <span className="work-nodes">{work.nodes.toLocaleString()} nodes</span>
              </button>
              <button type="button" className="remove" aria-label={`Remove ${work.name}`} disabled={props.busy} onClick={() => props.onDelete(work.name)}>×</button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>New picture</h2>
        <div className="field">
          <span className="label">Remove background</span>
          <div className="segments" role="group" aria-label="Remove background">
            {choices.map((choice) => (
              <button key={choice.label} type="button" aria-pressed={props.cutout === choice.id}
                onClick={() => props.onCutout(choice.id)}>
                {choice.label}
              </button>
            ))}
          </div>
          <p className="quiet">{chosen?.note}</p>
        </div>
        <div className="field">
          <span className="label">Clean up with Claude Code</span>
          <div className="segments two" role="group" aria-label="Clean up with Claude Code">
            <button type="button" aria-pressed={props.polish} disabled={!props.canPolish} onClick={() => props.onPolish(true)}>On</button>
            <button type="button" aria-pressed={!props.polish} onClick={() => props.onPolish(false)}>Off</button>
          </div>
          <p className="quiet">
            {!props.canPolish ? "Claude Code was not found on this computer."
              : props.polish ? "After the trace, Claude Code looks at the result and tidies it. A minute or two, on your plan. Undo goes back to the raw trace."
              : "The trace is left as it comes out."}
          </p>
        </div>
        <button type="button" className="button wide" disabled={props.busy} onClick={() => picker.current?.click()}>
          Upload pictures
        </button>
        <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp,image/bmp" multiple hidden
          onChange={(event) => { if (event.target.files?.length) props.onUpload(event.target.files); event.target.value = "" }} />
        <p className="label inputs-label">Input folder <span className="count">{props.inputs.length}</span></p>
        {props.inputs.length === 0 && <p className="quiet">Empty. Upload a picture, or copy files into assets/input_images.</p>}
        <ul className="inputs">
          {props.inputs.map((image) => (
            <li key={image.filename}>
              <button type="button" disabled={props.busy} title={image.filename} onClick={() => props.onStart(image.filename)}>
                <img src={inputUrl(image.filename)} alt={image.filename} loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  )
}
