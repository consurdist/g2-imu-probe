// Running statistics for IMU samples, kept per (pace, step) bucket.

export class Running {
  n = 0
  mean = 0
  private m2 = 0
  min = Infinity
  max = -Infinity

  push(v: number): void {
    this.n += 1
    const d = v - this.mean
    this.mean += d / this.n
    this.m2 += d * (v - this.mean)
    if (v < this.min) this.min = v
    if (v > this.max) this.max = v
  }

  get sd(): number {
    return this.n > 1 ? Math.sqrt(this.m2 / (this.n - 1)) : 0
  }
}

export interface Sample {
  t: number // performance.now() in ms when the event reached the WebView
  x: number
  y: number
  z: number
}

export class Bucket {
  readonly x = new Running()
  readonly y = new Running()
  readonly z = new Running()
  readonly mag = new Running()
  /** Inter-arrival times (ms) between consecutive samples inside this bucket. */
  readonly dt = new Running()
  private lastT: number | null = null

  constructor(
    readonly pace: number,
    readonly step: number,
  ) {}

  push(s: Sample, contiguous: boolean): void {
    this.x.push(s.x)
    this.y.push(s.y)
    this.z.push(s.z)
    this.mag.push(Math.hypot(s.x, s.y, s.z))
    if (contiguous && this.lastT !== null) this.dt.push(s.t - this.lastT)
    this.lastT = s.t
  }

  /** Events per second from the mean inter-arrival time. */
  get rate(): number {
    return this.dt.n > 0 && this.dt.mean > 0 ? 1000 / this.dt.mean : 0
  }
}

/** Rolling window of recent samples, for the live view. */
export class Window {
  private buf: Sample[] = []
  constructor(private spanMs: number) {}

  push(s: Sample): void {
    this.buf.push(s)
    const cutoff = s.t - this.spanMs
    while (this.buf.length && this.buf[0].t < cutoff) this.buf.shift()
  }

  clear(): void {
    this.buf = []
  }

  stats(now: number): { n: number; rate: number; x: Running; y: Running; z: Running; mag: Running } {
    const x = new Running()
    const y = new Running()
    const z = new Running()
    const mag = new Running()
    const cutoff = now - this.spanMs
    let n = 0
    for (const s of this.buf) {
      if (s.t < cutoff) continue
      n += 1
      x.push(s.x)
      y.push(s.y)
      z.push(s.z)
      mag.push(Math.hypot(s.x, s.y, s.z))
    }
    return { n, rate: n / (this.spanMs / 1000), x, y, z, mag }
  }
}
