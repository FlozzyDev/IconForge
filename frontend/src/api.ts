export interface Totals {
  paths: number
  shapes: number
  nodes: number
  bytes: number
  ssim: number
}

export interface Report extends Totals {
  size: [number, number]
  palette: Record<string, { shapes: number; nodes: number }>
  first: Totals
  edited?: boolean
}

export type SettingKey = "max_colors" | "detail" | "tolerance" | "trim_edge"

export interface Recipe {
  settings?: Partial<Record<SettingKey, number>> & Record<string, number>
  palette?: string[]
  recolor?: Record<string, string>
  keep?: { box: number[]; why?: string }[]
  flatten?: { box: number[]; why?: string }[]
  drop?: { at: number[]; why?: string }[]
  names?: { at: number[]; name: string }[]
}

export interface Work {
  name: string
  recipe: Recipe
  report: Report
  svg: string
  undo: number
}

export interface ChatLine {
  kind: "you" | "say" | "run" | "do" | "out" | "error" | "built" | "done"
  text?: string
  changed?: boolean
}

export interface WorkSummary extends Totals {
  name: string
  first: Totals
}

export interface InputImage {
  filename: string
  width?: number
  height?: number
}

export interface Model {
  id: string
  label: string
  note: string
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const reply = await fetch(`/api${url}`, options)
  if (!reply.ok) {
    const problem = await reply.json().catch(() => ({ detail: reply.statusText }))
    throw new Error(problem.detail || "The request failed")
  }
  return reply.json()
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
})

export const listWork = () => request<WorkSummary[]>("/work")
export const readWork = (name: string) => request<Work>(`/work/${name}`)
export const startWork = (image: string, cutout: string | null) =>
  request<Work>("/work", json("POST", { image, cutout }))
export const saveRecipe = (name: string, recipe: Recipe) =>
  request<Work>(`/work/${name}/recipe`, json("PUT", { recipe }))
export const deleteWork = (name: string) => request<{ deleted: string }>(`/work/${name}`, { method: "DELETE" })
export const listInput = () => request<InputImage[]>("/images/input")
export const options = () => request<{ cutouts: Model[]; assistant_model: string; assistant_found: boolean }>("/work/options")

export async function upload(file: File): Promise<InputImage> {
  const form = new FormData()
  form.append("file", file)
  return request("/upload", { method: "POST", body: form })
}

export const sourceUrl = (name: string, stamp: number) => `/api/work/${name}/source.png?v=${stamp}`
export const inputUrl = (filename: string) => `/api/images/input/${encodeURIComponent(filename)}`
export const downloadUrl = (name: string, kind: "svg" | "png" | "webp") => `/api/work/${name}/download/${kind}`

export const undoWork = (name: string) => request<Work>(`/work/${name}/undo`, { method: "POST" })
export const stopAsking = (name: string) =>
  request<{ stopped: boolean }>(`/work/${name}/stop`, { method: "POST", headers: { "X-IconForge": "page" } })

/** Send a request to Claude Code and call `onLine` for each line of progress as it arrives. */
/** `text` null asks for the first clean-up pass, whose wording the server keeps. */
export async function ask(name: string, text: string | null, onLine: (line: ChatLine) => void): Promise<void> {
  const reply = await fetch(`/api/work/${name}/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-IconForge": "page" },
    body: JSON.stringify(text === null ? { polish: true } : { text }),
  })
  if (!reply.ok || !reply.body) {
    const problem = await reply.json().catch(() => ({ detail: reply.statusText }))
    throw new Error(problem.detail || "The request failed")
  }
  const reader = reply.body.getReader()
  const decoder = new TextDecoder()
  let waiting = ""
  for (;;) {
    const { done, value } = await reader.read()
    waiting += decoder.decode(value ?? new Uint8Array(), { stream: !done })
    const lines = waiting.split("\n")
    waiting = lines.pop() ?? ""
    for (const line of lines) if (line.trim()) onLine(JSON.parse(line))
    if (done) break
  }
}

export const saveSvg = (name: string, svg: string) =>
  request<Work>(`/work/${name}/svg`, json("PUT", { svg }))
