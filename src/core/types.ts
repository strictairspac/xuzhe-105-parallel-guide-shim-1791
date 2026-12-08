export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone; color?: string; filled?: boolean }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

/** 演算当时保存的原始读数，用于事后把不同测区对齐到同一口径。 */
export type Sample = { id: string; name: string; position: number; reference: number; guide: number }
export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; samples?: Sample[]; result: Result }
export type Handoff = { runId: string; at: string; note: string }

export type OriginalFlag = { tone: Tone; value: string; detail: string }
export type RecheckPoint = {
  id: string; name: string; position: number; reference: number; guide: number
  predicted: number; raw: number
  shiftLeft: number; shiftRight: number; correctedLeft: number; correctedRight: number
}
export type RecheckMissing = {
  position: number; name: string; side: 'left' | 'right'
  original?: OriginalFlag
  detail: string
}
export type RecheckBasis = {
  fitPositions: number[]
  start: number
  end: number
  limitLeft: number
  limitRight: number
  sameLimit: boolean
  fit: string
  shim: string
}
export type RecheckVerdict = 'left' | 'right' | 'equal' | 'incomplete' | 'incomparable'
export type RecheckSource = 'snapshot' | 'records'
export type Recheck = {
  id: string; at: string
  leftRunId: string; rightRunId: string
  leftScenario: string; rightScenario: string
  status: 'aligned' | 'incomparable'
  reason: string
  leftPoints: Sample[]
  rightPoints: Sample[]
  leftSource: RecheckSource
  rightSource: RecheckSource
  degraded: string
  points: RecheckPoint[]
  missing: RecheckMissing[]
  basis: RecheckBasis | null
  leftMax: number | null
  rightMax: number | null
  verdict: RecheckVerdict
  headline: string
  detail: string
}

export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; rechecks: Recheck[]; role: Role }
