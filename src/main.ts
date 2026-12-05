import {
  waitForEvenAppBridge,
  TextContainerProperty,
  CreateStartUpPageContainer,
  TextContainerUpgrade,
  OsEventTypeList,
  type EvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import { Bucket, Window, type Sample } from './stats'
import { Uploader } from './upload'
import { initCompanion, type Companion } from './companion'
import { STEPS, PACES, fmt, type State } from './config'

const SWEEP_DWELL_MS = 5000
const DISPLAY_INTERVAL_MS = 500
const WINDOW_MS = 2000
const FAKE = new URLSearchParams(location.search).has('fake')
let fakeTimer: ReturnType<typeof setInterval> | undefined

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const state: State = {
  session: new Date().toISOString().replace(/[:.]/g, '-'),
  paceIdx: 0,
  step: 1,
  imuOn: false,
  sweeping: false,
  wearing: undefined,
  total: 0,
  last: null,
  lastRaw: '',
  imuError: '',
  buckets: new Map<string, Bucket>(),
}

const win = new Window(WINDOW_MS)
let lastBucketKey: string | null = null

const t0 = performance.now()
const now = () => performance.now() - t0

const bridge: EvenAppBridge = await waitForEvenAppBridge()
const uploader = new Uploader(state.session)
const companion: Companion = initCompanion({
  pacePrev: () => setPace(state.paceIdx - 1),
  paceNext: () => setPace(state.paceIdx + 1),
  stepPrev: () => setStep(state.step - 1),
  stepNext: () => setStep(state.step + 1),
  sweep: () => void runSweep(),
  toggleImu: () => void (state.imuOn ? stopImu() : startImu()),
})

uploader.push({ k: 'meta', t: now(), wall: new Date().toISOString(), ua: navigator.userAgent, session: state.session })

// ---------------------------------------------------------------------------
// Glasses page: 7 text containers. The footer captures input.
// ---------------------------------------------------------------------------
type Box = { id: number; name: string; x: number; y: number; w: number; h: number }
const BOX = {
  hdr: { id: 1, name: 'hdr', x: 0, y: 0, w: 576, h: 36 },
  step: { id: 2, name: 'step', x: 0, y: 36, w: 576, h: 36 },
  lbl: { id: 3, name: 'lbl', x: 0, y: 76, w: 70, h: 166 },
  now: { id: 4, name: 'now', x: 70, y: 76, w: 168, h: 166 },
  mean: { id: 5, name: 'mean', x: 238, y: 76, w: 168, h: 166 },
  sd: { id: 6, name: 'sd', x: 406, y: 76, w: 170, h: 166 },
  foot: { id: 7, name: 'foot', x: 0, y: 248, w: 576, h: 40 },
} satisfies Record<string, Box>

const shown = new Map<number, string>()

function textBox(b: Box, content: string, capture = false): TextContainerProperty {
  shown.set(b.id, content)
  return new TextContainerProperty({
    xPosition: b.x,
    yPosition: b.y,
    width: b.w,
    height: b.h,
    borderWidth: 0,
    borderColor: 0,
    paddingLength: 4,
    containerID: b.id,
    containerName: b.name,
    content,
    isEventCapture: capture ? 1 : 0,
  })
}

const created = await bridge.createStartUpPageContainer(
  new CreateStartUpPageContainer({
    containerTotalNum: 7,
    textObject: [
      textBox(BOX.hdr, 'IMU PROBE  starting...'),
      textBox(BOX.step, stepLine()),
      textBox(BOX.lbl, ' \nX\nY\nZ\n|v|'),
      textBox(BOX.now, 'now'),
      textBox(BOX.mean, 'mean'),
      textBox(BOX.sd, 'sd'),
      textBox(BOX.foot, 'tap: pace   swipe: step   2x tap: exit', true),
    ],
  }),
)
log('page', { result: created })
companion.status(`page: ${created === 0 ? 'ok' : `failed (${created})`}`)

// Text upgrades go out one at a time; a newer value replaces a queued one.
const pending = new Map<number, string>()
let flushing = false
function setText(b: Box, content: string): void {
  if (shown.get(b.id) === content) {
    pending.delete(b.id)
    return
  }
  pending.set(b.id, content)
  void flush()
}
async function flush(): Promise<void> {
  if (flushing) return
  flushing = true
  try {
    while (pending.size) {
      const [id, content] = pending.entries().next().value as [number, string]
      pending.delete(id)
      const b = Object.values(BOX).find(x => x.id === id)!
      await bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID: b.id, containerName: b.name, content }),
      )
      shown.set(id, content)
    }
  } finally {
    flushing = false
  }
}

// ---------------------------------------------------------------------------
// IMU control
// ---------------------------------------------------------------------------
async function startImu(): Promise<void> {
  const pace = PACES[state.paceIdx]
  lastBucketKey = null
  win.clear()
  if (FAKE) {
    // Simulator has no imuControl: synthesize a gravity-like signal instead.
    clearInterval(fakeTimer)
    fakeTimer = setInterval(() => {
      const ph = now() / 1000
      onImu(0.05 * Math.sin(ph * 3), -0.98 + 0.01 * Math.random(), 0.12 * Math.cos(ph))
    }, pace / 10)
    state.imuOn = true
    log('imuControl', { open: true, pace, fake: true })
    return
  }
  try {
    const ok = await bridge.imuControl(true, pace)
    state.imuOn = ok
    state.imuError = ok ? '' : 'imuControl returned false'
    log('imuControl', { open: true, pace, ok })
    companion.status(`imuControl(true, P${pace}) -> ${ok}`)
  } catch (err) {
    state.imuOn = false
    state.imuError = String(err)
    log('imuControl', { open: true, pace, error: state.imuError })
    companion.status(`imuControl(true, P${pace}) threw: ${state.imuError}`)
  }
}

async function stopImu(): Promise<void> {
  state.imuOn = false
  if (FAKE) {
    clearInterval(fakeTimer)
    return
  }
  try {
    const ok = await bridge.imuControl(false)
    log('imuControl', { open: false, ok })
    companion.status(`imuControl(false) -> ${ok}`)
  } catch (err) {
    log('imuControl', { open: false, error: String(err) })
  }
}

async function setPace(idx: number): Promise<void> {
  state.paceIdx = (idx + PACES.length) % PACES.length
  if (state.imuOn) await stopImu()
  await startImu()
  render()
}

function setStep(step: number): void {
  state.step = (step + STEPS.length) % STEPS.length
  lastBucketKey = null
  win.clear()
  log('step', { step: state.step, label: STEPS[state.step] })
  render()
}

async function runSweep(): Promise<void> {
  if (state.sweeping) {
    state.sweeping = false
    return
  }
  state.sweeping = true
  setStep(1)
  log('sweep', { start: true })
  for (let i = 0; i < PACES.length && state.sweeping; i++) {
    await setPace(i)
    await sleep(SWEEP_DWELL_MS)
  }
  log('sweep', { done: state.sweeping })
  state.sweeping = false
  // Back to the fastest pace (P100 = 10 Hz) for the pose steps.
  await setPace(0)
}

function onImu(x: number, y: number, z: number): void {
  const s: Sample = { t: now(), x, y, z }
  const pace = PACES[state.paceIdx]
  const key = `${pace}|${state.step}`
  let b = state.buckets.get(key)
  if (!b) state.buckets.set(key, (b = new Bucket(pace, state.step)))
  b.push(s, lastBucketKey === key)
  lastBucketKey = key
  win.push(s)
  state.total += 1
  state.last = s
  uploader.push({ k: 'imu', t: round(s.t, 2), pace, step: state.step, x, y, z })
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
function eventTypeOf(envelope?: { eventType?: OsEventTypeList }): OsEventTypeList | null {
  if (!envelope) return null
  return envelope.eventType ?? OsEventTypeList.CLICK_EVENT
}

let rawLogged = 0
bridge.onEvenHubEvent(event => {
  const sys = event.sysEvent
  const imu = sys?.imuData
  if (imu) {
    // Keep the first few envelopes whole, to see every field the host sends.
    if (rawLogged < 5) {
      rawLogged += 1
      // jsonData is the host payload before the SDK maps it to models.
      const raw = JSON.stringify((event as { jsonData?: unknown }).jsonData ?? sys)
      log('rawImu', { raw: JSON.parse(raw) })
      state.lastRaw = raw
    }
    onImu(Number(imu.x), Number(imu.y), Number(imu.z))
    return
  }

  const sysType = eventTypeOf(sys)
  const textType = eventTypeOf(event.textEvent)
  log('event', {
    sysType,
    textType,
    src: sys?.eventSource,
    raw: JSON.parse(JSON.stringify(event)),
  })

  if (sysType === OsEventTypeList.DOUBLE_CLICK_EVENT || textType === OsEventTypeList.DOUBLE_CLICK_EVENT) {
    void shutdown()
    return
  }
  if (sysType === OsEventTypeList.CLICK_EVENT || textType === OsEventTypeList.CLICK_EVENT) {
    if (!state.sweeping) void setPace(state.paceIdx + 1)
    return
  }
  if (textType === OsEventTypeList.SCROLL_BOTTOM_EVENT || sysType === OsEventTypeList.SCROLL_BOTTOM_EVENT) {
    setStep(state.step + 1)
    return
  }
  if (textType === OsEventTypeList.SCROLL_TOP_EVENT || sysType === OsEventTypeList.SCROLL_TOP_EVENT) {
    setStep(state.step - 1)
    return
  }
  if (sysType === OsEventTypeList.FOREGROUND_ENTER_EVENT) {
    // The host may drop the IMU stream while we were in the background.
    void startImu()
    return
  }
  if (
    sysType === OsEventTypeList.FOREGROUND_EXIT_EVENT ||
    sysType === OsEventTypeList.SYSTEM_EXIT_EVENT ||
    sysType === OsEventTypeList.ABNORMAL_EXIT_EVENT
  ) {
    void uploader.flush()
  }
})

bridge.onDeviceStatusChanged(status => {
  state.wearing = status.isWearing
  log('deviceStatus', JSON.parse(JSON.stringify(status)))
})

// shutDownPageContainer(1) only shows the system exit-confirmation dialog.
// If the user cancels it, the app gets FOREGROUND_ENTER and carries on, so
// nothing is torn down here; the real exit arrives as SYSTEM_EXIT_EVENT.
async function shutdown(): Promise<void> {
  await uploader.flush()
  const ok = await bridge.shutDownPageContainer(1)
  log('shutdown', { ok })
}

// ---------------------------------------------------------------------------
// Rendering (glasses + phone)
// ---------------------------------------------------------------------------
function stepLine(): string {
  return `${state.step}/${STEPS.length - 1}  ${STEPS[state.step]}`
}

function render(): void {
  const t = now()
  const w = win.stats(t)
  const pace = PACES[state.paceIdx]
  const flags = [state.sweeping ? 'SWEEP' : '', state.imuOn ? '' : 'OFF', state.wearing === false ? 'not worn' : '']
    .filter(Boolean)
    .join(' ')
  setText(BOX.hdr, `IMU P${pace}  ${w.rate.toFixed(1)}/s  n=${state.total}  ${flags}`)
  setText(BOX.step, stepLine())
  const l = state.last
  if (!l) {
    setText(BOX.now, state.imuOn ? 'now\nwaiting\nfor IMU\ndata...' : 'now\nIMU off')
    if (state.imuError) setText(BOX.mean, `IMU error:\n${state.imuError.slice(0, 120)}`)
  } else {
    setText(BOX.now, ['now', fmt(l.x), fmt(l.y), fmt(l.z), fmt(Math.hypot(l.x, l.y, l.z))].join('\n'))
  }
  if (w.n) {
    setText(BOX.mean, ['mean', fmt(w.x.mean), fmt(w.y.mean), fmt(w.z.mean), fmt(w.mag.mean)].join('\n'))
    setText(BOX.sd, ['sd', fmt(w.x.sd), fmt(w.y.sd), fmt(w.z.sd), fmt(w.mag.sd)].join('\n'))
  }
  companion.render(state, w, uploader.status())
}

setInterval(render, DISPLAY_INTERVAL_MS)

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------
try {
  const info = await bridge.getDeviceInfo()
  log('deviceInfo', info ? JSON.parse(JSON.stringify(info)) : null)
  state.wearing = info?.status?.isWearing
} catch (err) {
  log('deviceInfo', { error: String(err) })
}
await startImu()
render()

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function log(kind: string, data: unknown): void {
  console.log(`[imu-probe] ${kind}`, data)
  uploader.push({ k: kind, t: round(now(), 2), pace: PACES[state.paceIdx], step: state.step, data })
}

function round(v: number, d: number): number {
  const f = 10 ** d
  return Math.round(v * f) / f
}

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms))
}
