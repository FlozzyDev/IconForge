import { useEffect, useRef, useState } from "react"
import * as api from "./api"
import type { ChatLine } from "./api"

interface ChatProps {
  name: string
  model: string
  /** Set to the picture's name to run the first clean-up pass on it, once. */
  polish: string | null
  onPolished: () => void
  onBuilt: () => void
  onWorking: (working: boolean) => void
}

const PROMPTS = ["Clean it up: fewer colours, keep what matters", "Make the outline one solid black", "Smooth out the texture", "Name the main parts"]

export function Chat({ name, model, polish, onPolished, onBuilt, onWorking }: ChatProps) {
  const [logs, setLogs] = useState<Record<string, ChatLine[]>>({})
  const [text, setText] = useState("")
  const [working, setWorking] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const lines = logs[name] ?? []

  useEffect(() => {
    const log = end.current?.parentElement
    if (log) log.scrollTop = log.scrollHeight
  }, [lines.length])

  const add = (line: ChatLine) => setLogs((all) => ({ ...all, [name]: [...(all[name] ?? []), line] }))

  const send = async (request: string | null) => {
    if ((request !== null && !request.trim()) || working) return
    setText("")
    setWorking(true)
    onWorking(true)
    add({ kind: "you", text: request === null ? "First clean-up pass (automatic)" : request.trim() })
    try {
      await api.ask(name, request === null ? null : request.trim(), (line) => {
        if (line.kind === "built" || line.kind === "done") onBuilt()
        else add(line)
      })
    } catch (error) {
      add({ kind: "error", text: error instanceof Error ? error.message : String(error) })
    } finally {
      setWorking(false)
      onWorking(false)
    }
  }

  const sendRef = useRef(send)
  useEffect(() => { sendRef.current = send })
  useEffect(() => {
    if (polish !== name) return
    const soon = setTimeout(() => { onPolished(); sendRef.current(null) }, 0)
    return () => clearTimeout(soon)
  }, [polish, name, onPolished])

  return (
    <section className="chat" aria-label="Ask Claude Code">
      <header>
        <span className="chat-title">claude code</span>
        <span className="chat-state">{model} · {working ? "working" : "idle"}</span>
      </header>
      <div className="chat-log" role="log" aria-live="polite">
        {lines.length === 0 && (
          <p className="chat-hint">
            Say what you want from this SVG. Claude Code looks at the picture, changes the recipe and
            traces again. Each request uses your Claude Code plan.
          </p>
        )}
        {lines.map((line, index) => (
          <p key={index} className={`line line-${line.kind}`}>{line.text}</p>
        ))}
        <div ref={end} />
      </div>
      {lines.length === 0 && (
        <div className="chat-prompts">
          {PROMPTS.map((prompt) => (
            <button key={prompt} type="button" disabled={working} onClick={() => send(prompt)}>{prompt}</button>
          ))}
        </div>
      )}
      <form onSubmit={(event) => { event.preventDefault(); send(text) }}>
        <span aria-hidden="true">&gt;</span>
        <input value={text} onChange={(event) => setText(event.target.value)} maxLength={2000}
          placeholder="ask for a change" aria-label="Request for Claude Code" disabled={working} />
        {working
          ? <button type="button" onClick={() => api.stopAsking(name).catch(() => {})}>stop</button>
          : <button type="submit" disabled={!text.trim()}>send</button>}
      </form>
    </section>
  )
}
