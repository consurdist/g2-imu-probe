// Phone-side companion UI: live readout, controls, and a per-pose summary
// table so results can be read without opening the logs.

import { STEPS, PACES, fmt, type State } from './config'
import type { Running } from './stats'

export interface Actions {
  pacePrev: () => void
  paceNext: () => void
  stepPrev: () => void
  stepNext: () => void
  sweep: () => void
  toggleImu: () => void
}

export interface Companion {
  status: (msg: string) => void
  render: (
    state: State,
    w: { n: number; rate: number; x: Running; y: Running; z: Running; mag: Running },
    upload: string,
  ) => void
}

export function initCompanion(actions: Actions): Companion {
  const app = document.getElementById('app')!
  app.innerHTML = `
    <h1>IMU Probe</h1>
    <div id="live" class="mono"></div>
    <div class="row">
      <button data-a="pacePrev">Pace −</button>
      <button data-a="paceNext">Pace +</button>
      <button data-a="toggleImu" id="imuBtn">IMU off</button>
    </div>
    <div class="row">
      <button data-a="stepPrev">Step −</button>
      <button data-a="stepNext">Step +</button>
      <button data-a="sweep" id="sweepBtn">Pace sweep</button>
    </div>
    <div id="step" class="step"></div>
    <h2>Per pace × step</h2>
    <div class="scroll"><table id="tbl" class="mono"></table></div>
    <h2>Status</h2>
    <div id="upload" class="mono small"></div>
    <div id="msgs" class="mono small"></div>
    <h2>First raw IMU event</h2>
    <pre id="raw" class="mono small"></pre>
  `
  for (const btn of app.querySelectorAll<HTMLButtonElement>('button[data-a]')) {
    const a = btn.dataset.a as keyof Actions
    btn.addEventListener('click', () => actions[a]())
  }

  const $ = (id: string) => document.getElementById(id)!
  const msgs: string[] = []

  return {
    status(msg) {
      msgs.unshift(`${new Date().toLocaleTimeString()}  ${msg}`)
      msgs.length = Math.min(msgs.length, 8)
      $('msgs').textContent = msgs.join('\n')
    },
    render(state, w, upload) {
      const pace = PACES[state.paceIdx]
      const l = state.last
      $('live').textContent = [
        `pace P${pace}   ${w.rate.toFixed(1)} ev/s   total ${state.total}   worn ${state.wearing ?? '?'}`,
        `       now        mean(2s)    sd(2s)`,
        ...(['x', 'y', 'z'] as const).map(
          k => `${k}   ${pad(l ? fmt(l[k]) : '-')} ${pad(w.n ? fmt(w[k].mean) : '-')} ${pad(w.n ? fmt(w[k].sd) : '-')}`,
        ),
        `|v| ${pad(l ? fmt(Math.hypot(l.x, l.y, l.z)) : '-')} ${pad(w.n ? fmt(w.mag.mean) : '-')} ${pad(w.n ? fmt(w.mag.sd) : '-')}`,
      ].join('\n')
      $('step').textContent = `Step ${state.step}: ${STEPS[state.step]}`
      $('imuBtn').textContent = state.imuOn ? 'IMU off' : 'IMU on'
      $('sweepBtn').textContent = state.sweeping ? 'Stop sweep' : 'Pace sweep'
      $('upload').textContent = `session ${state.session}\nupload: ${upload}`
      $('raw').textContent = state.lastRaw || '(none yet)'

      const rows = [...state.buckets.values()].sort((a, b) => a.step - b.step || a.pace - b.pace)
      $('tbl').innerHTML =
        '<tr><th>step</th><th>pace</th><th>n</th><th>ev/s</th><th>dt min/max ms</th><th>x mean±sd</th><th>y mean±sd</th><th>z mean±sd</th><th>|v| mean±sd</th></tr>' +
        rows
          .map(
            b =>
              `<tr><td>${b.step}</td><td>P${b.pace}</td><td>${b.x.n}</td><td>${b.rate.toFixed(1)}</td>` +
              `<td>${b.dt.n ? `${b.dt.min.toFixed(0)}/${b.dt.max.toFixed(0)}` : '-'}</td>` +
              [b.x, b.y, b.z, b.mag].map(r => `<td>${fmt(r.mean)}±${fmt(r.sd).slice(1)}</td>`).join('') +
              '</tr>',
          )
          .join('')
    },
  }
}

function pad(s: string): string {
  return s.padStart(10)
}
