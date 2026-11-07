import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const dataDir = join(here, '..', 'data')
mkdirSync(dataDir, { recursive: true })

export const dbPath = process.env.AGRO_DB ?? join(dataDir, 'agromanager.db')
export const db = new DatabaseSync(dbPath)

db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')
db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'))

export function tableCounts(): Record<string, number> {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[]
  const out: Record<string, number> = {}
  for (const { name } of tables) {
    const row = db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }
    out[name] = row.n
  }
  return out
}
