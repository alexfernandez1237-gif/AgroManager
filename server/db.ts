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

