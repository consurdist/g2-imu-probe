import { ImuReportPace } from '@evenrealities/even_hub_sdk'
import type { Bucket, Sample } from './stats'

// Probe protocol: each step is a head pose or motion. Every sample is tagged
// with the current step, so the logs can be compared pose by pose.
export const STEPS = [
  'Free: no label',
  'Still: face forward, hold',
  'Look down at floor, hold',
  'Look up at ceiling, hold',
  'Tilt: right ear to shoulder, hold',
  'Turn head left 90 deg, hold',
  'Nod repeatedly (yes-yes)',
  'Shake head (no-no)',
  'Off: on table, lenses face ceiling',
]

export const PACES: ImuReportPace[] = [
  ImuReportPace.P100,
  ImuReportPace.P200,
  ImuReportPace.P300,
  ImuReportPace.P400,
  ImuReportPace.P500,
  ImuReportPace.P600,
  ImuReportPace.P700,
  ImuReportPace.P800,
  ImuReportPace.P900,
  ImuReportPace.P1000,
]

export interface State {
  session: string
  paceIdx: number
  step: number
  imuOn: boolean
  sweeping: boolean
  wearing: boolean | undefined
  total: number
  last: Sample | null
  lastRaw: string
  imuError: string
  buckets: Map<string, Bucket>
}

/** Signed number with precision that adapts to magnitude (units are unknown). */
export function fmt(v: number): string {
  if (!Number.isFinite(v)) return String(v)
  const a = Math.abs(v)
  const s = a >= 1000 ? v.toFixed(0) : a >= 100 ? v.toFixed(1) : a >= 10 ? v.toFixed(2) : v.toFixed(3)
  return v >= 0 ? `+${s}` : s
}
