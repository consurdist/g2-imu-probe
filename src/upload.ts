// Batches log records and POSTs them to the dev server's /__imu-log sink
// (see vite.config.ts). The page is served by that same dev server, so the
// request is same-origin. Records stay queued while uploads fail.

const MAX_QUEUE = 200_000
const INTERVAL_MS = 1000

export class Uploader {
  private queue: unknown[] = []
  private sent = 0
  private dropped = 0
  private lastError = ''
  private busy = false

  constructor(private session: string) {
    setInterval(() => void this.flush(), INTERVAL_MS)
  }

  push(record: unknown): void {
    this.queue.push(record)
    if (this.queue.length > MAX_QUEUE) {
      this.queue.shift()
      this.dropped += 1
    }
  }

  async flush(): Promise<void> {
    if (this.busy || !this.queue.length) return
    this.busy = true
    const batch = this.queue.slice(0, 5000)
    try {
      const res = await fetch(`/__imu-log?session=${encodeURIComponent(this.session)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      this.queue.splice(0, batch.length)
      this.sent += batch.length
      this.lastError = ''
    } catch (err) {
      this.lastError = String(err)
    } finally {
      this.busy = false
    }
  }

  status(): string {
    const parts = [`sent ${this.sent}`, `queued ${this.queue.length}`]
    if (this.dropped) parts.push(`dropped ${this.dropped}`)
    if (this.lastError) parts.push(`error: ${this.lastError}`)
    return parts.join(' · ')
  }
}
