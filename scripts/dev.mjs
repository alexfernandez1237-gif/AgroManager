// Levanta el backend (Express + SQLite) y el frontend (Vite) en paralelo.
import { spawn } from 'node:child_process'

const procs = [
  spawn(process.execPath, ['--env-file-if-exists=.env', '--watch', '--disable-warning=ExperimentalWarning', 'server/index.ts'], { stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' }),
]
const stop = () => { for (const p of procs) p.kill(); process.exit() }
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
for (const p of procs) p.on('exit', (code) => { if (code) stop() })
