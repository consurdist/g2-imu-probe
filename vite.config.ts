import { defineConfig, type Plugin } from 'vite'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

// Dev-only log sink. The phone loads the app from this dev server, so the app
// can POST batches of IMU records to its own origin and they land on the Mac
// as logs/<session>.jsonl (one JSON record per line).
function imuLogSink(): Plugin {
  const dir = join(process.cwd(), 'logs')
  return {
    name: 'imu-log-sink',
    configureServer(server) {
      mkdirSync(dir, { recursive: true })
      server.middlewares.use('/__imu-log', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 200
          res.end('ok')
          return
        }
        const url = new URL(req.url ?? '/', 'http://x')
        const session = (url.searchParams.get('session') ?? 'unknown').replace(/[^a-zA-Z0-9_-]/g, '')
        let body = ''
        req.on('data', chunk => (body += chunk))
        req.on('end', () => {
          try {
            const records = JSON.parse(body) as unknown[]
            const lines = records.map(r => JSON.stringify(r)).join('\n')
            if (lines) appendFileSync(join(dir, `${session}.jsonl`), lines + '\n')
            res.statusCode = 204
            res.end()
          } catch (err) {
            res.statusCode = 400
            res.end(String(err))
          }
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [imuLogSink()],
  server: { host: true, port: 5173 },
  build: { target: 'esnext' },
})
