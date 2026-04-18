'use server'

import { promises as fs } from 'fs'
import path from 'path'

const DATA_DIR = path.join(process.cwd(), 'data')
const CURRENT = path.join(DATA_DIR, 'current.json')
const BACKUP = path.join(DATA_DIR, 'backup.json')

async function ensureDir() {
  await fs.mkdir(DATA_DIR, { recursive: true })
}

export async function saveGame(state: unknown): Promise<void> {
  await ensureDir()
  await fs.writeFile(CURRENT, JSON.stringify(state, null, 2), 'utf8')
}

export async function loadGame(): Promise<unknown | null> {
  try {
    const raw = await fs.readFile(CURRENT, 'utf8')
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export async function resetGame(): Promise<void> {
  await ensureDir()
  try {
    const raw = await fs.readFile(CURRENT, 'utf8')
    await fs.writeFile(BACKUP, raw, 'utf8')
  } catch {
    // niente da archiviare
  }
  try {
    await fs.unlink(CURRENT)
  } catch {
    // already absent
  }
}

export async function restoreGame(): Promise<unknown | null> {
  try {
    const raw = await fs.readFile(BACKUP, 'utf8')
    await ensureDir()
    await fs.writeFile(CURRENT, raw, 'utf8')
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export async function wipeAll(): Promise<void> {
  for (const f of [CURRENT, BACKUP]) {
    try { await fs.unlink(f) } catch { /* missing */ }
  }
}
