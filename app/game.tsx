'use client'

import { useState, useEffect, useRef, useTransition } from 'react'
import { saveGame, resetGame, restoreGame, wipeAll } from './actions'

type ActionKey = 'soloMade' | 'soloMiss' | 'teamMade' | 'teamMiss'

type Player = {
  id: string
  name: string
  onCourt: boolean
  timeOnCourtMs: number
  sessionWallStart: number | null
  soloMade: number
  soloMiss: number
  teamMade: number
  teamMiss: number
}

type GameEvent = {
  t: number
  q: number
  qMs: number
  type: string
  playerId?: string
  playerName?: string
}

type GameState = {
  quarter: number
  quarterElapsedMs: number
  quarterEnded: boolean
  running: boolean
  lastStartAt: number | null
  players: Player[]
  events: GameEvent[]
  updatedAt: number
}

const INITIAL_STATE: GameState = {
  quarter: 1,
  quarterElapsedMs: 0,
  quarterEnded: false,
  running: false,
  lastStartAt: null,
  players: [],
  events: [],
  updatedAt: 0,
}

function freezeState(s: GameState): GameState {
  const now = Date.now()
  const qMs = s.running && s.lastStartAt != null ? s.quarterElapsedMs + (now - s.lastStartAt) : s.quarterElapsedMs
  return {
    ...s,
    quarterElapsedMs: qMs,
    running: false,
    lastStartAt: null,
    players: s.players.map(p => p.sessionWallStart != null
      ? { ...p, timeOnCourtMs: p.timeOnCourtMs + (now - p.sessionWallStart), sessionWallStart: null }
      : p),
    updatedAt: now,
  }
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

function genId(): string {
  return Math.random().toString(36).slice(2, 10)
}

function sanitize(raw: unknown): GameState {
  if (!raw || typeof raw !== 'object') return { ...INITIAL_STATE }
  const s = raw as Partial<GameState>
  return {
    quarter: typeof s.quarter === 'number' ? s.quarter : 1,
    quarterElapsedMs: typeof s.quarterElapsedMs === 'number' ? s.quarterElapsedMs : 0,
    quarterEnded: !!s.quarterEnded,
    running: false,
    lastStartAt: null,
    players: Array.isArray(s.players) ? s.players.map(p => ({
      id: p.id ?? genId(),
      name: p.name ?? '???',
      onCourt: !!p.onCourt,
      timeOnCourtMs: p.timeOnCourtMs ?? 0,
      sessionWallStart: null,
      soloMade: p.soloMade ?? 0,
      soloMiss: p.soloMiss ?? 0,
      teamMade: p.teamMade ?? 0,
      teamMiss: p.teamMiss ?? 0,
    })) : [],
    events: Array.isArray(s.events) ? s.events : [],
    updatedAt: s.updatedAt ?? 0,
  }
}

export default function Game({ initial }: { initial: unknown }) {
  const [state, setState] = useState<GameState>(() => sanitize(initial))
  const [, setTick] = useState(0)
  const [newName, setNewName] = useState('')
  const [, startTransition] = useTransition()

  useEffect(() => {
    if (!state.running) return
    const id = setInterval(() => setTick(t => t + 1), 500)
    return () => clearInterval(id)
  }, [state.running])

  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    const snapshot = freezeState(state)
    startTransition(() => { void saveGame(snapshot) })
  }, [state])

  const now = Date.now()
  const liveQuarterMs = state.running && state.lastStartAt != null
    ? state.quarterElapsedMs + (now - state.lastStartAt)
    : state.quarterElapsedMs
  const livePlayingMs = (p: Player): number =>
    p.sessionWallStart != null ? p.timeOnCourtMs + (now - p.sessionWallStart) : p.timeOnCourtMs

  function startQuarter() {
    setState(s => {
      if (s.running) return s
      const n = Date.now()
      return {
        ...s,
        running: true,
        quarterEnded: false,
        lastStartAt: n,
        players: s.players.map(p => p.onCourt ? { ...p, sessionWallStart: n } : p),
        events: [...s.events, { t: n, q: s.quarter, qMs: s.quarterElapsedMs, type: 'quarter_start' }],
        updatedAt: n,
      }
    })
  }

  function endQuarter() {
    if (!confirm(`Terminare il Q${state.quarter}?`)) return
    setState(s => {
      if (!s.running) return s
      const n = Date.now()
      const delta = s.lastStartAt != null ? n - s.lastStartAt : 0
      return {
        ...s,
        running: false,
        lastStartAt: null,
        quarterElapsedMs: s.quarterElapsedMs + delta,
        quarterEnded: true,
        players: s.players.map(p => p.sessionWallStart != null
          ? { ...p, timeOnCourtMs: p.timeOnCourtMs + (n - p.sessionWallStart), sessionWallStart: null }
          : p),
        events: [...s.events, { t: n, q: s.quarter, qMs: s.quarterElapsedMs + delta, type: 'quarter_end' }],
        updatedAt: n,
      }
    })
  }

  function nextQuarter() {
    setState(s => {
      if (s.quarter >= 4) return s
      const n = Date.now()
      return {
        ...s,
        quarter: s.quarter + 1,
        quarterElapsedMs: 0,
        quarterEnded: false,
        running: false,
        lastStartAt: null,
        players: s.players.map(p => ({ ...p, sessionWallStart: null })),
        updatedAt: n,
      }
    })
  }

  function resetQuarterClock() {
    if (!confirm('Azzerare il cronometro del quarto corrente? Le azioni registrate restano.')) return
    setState(s => ({
      ...s,
      running: false,
      lastStartAt: null,
      quarterElapsedMs: 0,
      quarterEnded: false,
      players: s.players.map(p => ({ ...p, sessionWallStart: null })),
      events: s.events.filter(e => !(e.type === 'quarter_start' && e.q === s.quarter && e.qMs === 0)),
      updatedAt: Date.now(),
    }))
  }

  function addPlayer() {
    const name = newName.trim()
    if (!name) return
    setState(s => ({
      ...s,
      players: [...s.players, {
        id: genId(), name, onCourt: false, timeOnCourtMs: 0, sessionWallStart: null,
        soloMade: 0, soloMiss: 0, teamMade: 0, teamMiss: 0,
      }],
      updatedAt: Date.now(),
    }))
    setNewName('')
  }

  function removePlayer(id: string) {
    if (!confirm('Rimuovere il giocatore e tutte le sue statistiche?')) return
    setState(s => ({ ...s, players: s.players.filter(p => p.id !== id), updatedAt: Date.now() }))
  }

  function togglePlayerOnCourt(id: string) {
    setState(s => {
      const n = Date.now()
      const p0 = s.players.find(p => p.id === id)
      if (!p0) return s
      const entering = !p0.onCourt
      const curQMs = s.running && s.lastStartAt != null ? s.quarterElapsedMs + (n - s.lastStartAt) : s.quarterElapsedMs
      return {
        ...s,
        players: s.players.map(p => {
          if (p.id !== id) return p
          if (p.onCourt) {
            const add = p.sessionWallStart != null ? n - p.sessionWallStart : 0
            return { ...p, onCourt: false, timeOnCourtMs: p.timeOnCourtMs + add, sessionWallStart: null }
          }
          return { ...p, onCourt: true, sessionWallStart: s.running ? n : null }
        }),
        events: [...s.events, { t: n, q: s.quarter, qMs: curQMs, type: entering ? 'enter' : 'exit', playerId: id, playerName: p0.name }],
        updatedAt: n,
      }
    })
  }

  function recordAction(playerId: string, type: ActionKey) {
    setState(s => {
      const n = Date.now()
      const p = s.players.find(pp => pp.id === playerId)
      if (!p) return s
      const curQMs = s.running && s.lastStartAt != null ? s.quarterElapsedMs + (n - s.lastStartAt) : s.quarterElapsedMs
      return {
        ...s,
        players: s.players.map(pp => pp.id === playerId ? { ...pp, [type]: pp[type] + 1 } : pp),
        events: [...s.events, { t: n, q: s.quarter, qMs: curQMs, type, playerId, playerName: p.name }],
        updatedAt: n,
      }
    })
  }

  function undoLastEvent() {
    setState(s => {
      if (s.events.length === 0) return s
      const last = s.events[s.events.length - 1]
      const events = s.events.slice(0, -1)
      if (last.type === 'soloMade' || last.type === 'soloMiss' || last.type === 'teamMade' || last.type === 'teamMiss') {
        const key = last.type as ActionKey
        return {
          ...s,
          players: s.players.map(p => p.id === last.playerId ? { ...p, [key]: Math.max(0, p[key] - 1) } : p),
          events,
          updatedAt: Date.now(),
        }
      }
      return { ...s, events, updatedAt: Date.now() }
    })
  }

  async function handleResetStats() {
    if (!confirm('Reset statistiche: azzera stats e eventi, mantiene i giocatori. Backup aggiornato (Ripristina per annullare).')) return
    await resetGame()
    setState(s => ({
      quarter: 1,
      quarterElapsedMs: 0,
      quarterEnded: false,
      running: false,
      lastStartAt: null,
      players: s.players.map(p => ({
        ...p,
        timeOnCourtMs: 0,
        sessionWallStart: null,
        soloMade: 0,
        soloMiss: 0,
        teamMade: 0,
        teamMiss: 0,
      })),
      events: [],
      updatedAt: Date.now(),
    }))
  }

  async function handleNewGame() {
    if (!confirm('Nuova partita: backup dei dati attuali e pulisce tutto (roster incluso). Ripristinabile dal backup.')) return
    await resetGame()
    setState({ ...INITIAL_STATE, updatedAt: Date.now() })
  }

  async function handleWipe() {
    if (!confirm('⚠ Elimina DEFINITIVAMENTE tutti i dati e il backup. Non sarà possibile ripristinare. Procedere?')) return
    if (!confirm('Sei davvero sicuro? Ultima conferma.')) return
    await wipeAll()
    setState({ ...INITIAL_STATE, updatedAt: Date.now() })
  }

  async function handleRestore() {
    if (!confirm('Ripristinare dal backup? Lo stato corrente sarà sostituito.')) return
    const data = await restoreGame()
    if (data == null) {
      alert('Nessun backup disponibile.')
      return
    }
    setState(sanitize(data))
  }

  const onCourtPlayers = state.players.filter(p => p.onCourt)
  const benchPlayers = state.players.filter(p => !p.onCourt)
  const showStart = !state.running && !state.quarterEnded
  const showEnd = state.running
  const showNext = !state.running && state.quarterEnded && state.quarter < 4
  const showGameEnd = !state.running && state.quarterEnded && state.quarter >= 4

  return (
    <div className="min-h-screen bg-zinc-100 text-zinc-900 p-2 sm:p-3 select-none">
      <div className="max-w-6xl mx-auto space-y-2">

        <section className="bg-white rounded-xl shadow px-3 py-2 flex items-center gap-3">
          <div className="text-3xl font-bold tabular-nums w-16 text-center">Q{state.quarter}</div>
          <div className="flex-1 text-center">
            <div className="text-xs uppercase tracking-wide text-zinc-500">Tempo quarto</div>
            <div className={`text-4xl font-bold tabular-nums leading-none ${state.running ? 'text-green-600' : state.quarterEnded ? 'text-zinc-400' : 'text-zinc-800'}`}>
              {formatClock(liveQuarterMs)}
            </div>
          </div>
          <div className="flex gap-2">
            {showStart && (
              <button
                onClick={startQuarter}
                disabled={state.players.length === 0}
                className="px-5 py-3 rounded-xl text-lg font-bold shadow bg-green-600 text-white active:scale-95 disabled:opacity-40"
              >
                ▶ Inizio Q{state.quarter}
              </button>
            )}
            {showEnd && (
              <>
                <button onClick={resetQuarterClock} className="px-3 py-3 rounded-xl bg-zinc-200 text-sm font-medium active:scale-95">
                  ↺ Azzera
                </button>
                <button onClick={endQuarter} className="px-5 py-3 rounded-xl text-lg font-bold shadow bg-red-600 text-white active:scale-95">
                  ⏹ Fine Q{state.quarter}
                </button>
              </>
            )}
            {showNext && (
              <button onClick={nextQuarter} className="px-5 py-3 rounded-xl text-lg font-bold shadow bg-blue-600 text-white active:scale-95">
                ▶ Q{state.quarter + 1}
              </button>
            )}
            {showGameEnd && (
              <div className="px-5 py-3 rounded-xl bg-zinc-300 text-zinc-700 font-bold">Fine partita</div>
            )}
          </div>
        </section>

        <section className="bg-white rounded-xl shadow px-3 py-2">
          <div className="flex items-center gap-2 mb-2">
            <h2 className="text-sm font-semibold flex-1">In campo ({onCourtPlayers.length})</h2>
            <button
              onClick={undoLastEvent}
              disabled={state.events.length === 0}
              className="px-2 py-1 text-xs rounded bg-zinc-200 font-medium active:scale-95 disabled:opacity-40"
            >
              ↶ Annulla ultimo
            </button>
          </div>
          {onCourtPlayers.length === 0 && (
            <p className="text-zinc-500 italic text-sm">Nessun giocatore in campo.</p>
          )}
          <div className="space-y-1.5">
            {onCourtPlayers.map(p => (
              <div key={p.id} className="flex items-center gap-2 border-l-4 border-green-500 bg-green-50 rounded-lg pl-2 pr-1 py-1">
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-base leading-tight truncate">{p.name}</div>
                  <div className="text-[11px] text-zinc-600 tabular-nums leading-tight">
                    {formatClock(livePlayingMs(p))} · S {p.soloMade}/{p.soloMade + p.soloMiss} · Sq {p.teamMade}/{p.teamMade + p.teamMiss}
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  <button onClick={() => recordAction(p.id, 'soloMade')} className="w-20 h-12 rounded-md bg-green-600 text-white font-bold active:scale-95 flex flex-col items-center justify-center leading-none">
                    <span className="text-[10px] font-semibold tracking-wide opacity-90">SOLITARIA</span>
                    <span className="text-lg">✓</span>
                  </button>
                  <button onClick={() => recordAction(p.id, 'soloMiss')} className="w-20 h-12 rounded-md bg-red-600 text-white font-bold active:scale-95 flex flex-col items-center justify-center leading-none">
                    <span className="text-[10px] font-semibold tracking-wide opacity-90">SOLITARIA</span>
                    <span className="text-lg">✗</span>
                  </button>
                  <button onClick={() => recordAction(p.id, 'teamMade')} className="w-20 h-12 rounded-md bg-emerald-700 text-white font-bold active:scale-95 flex flex-col items-center justify-center leading-none">
                    <span className="text-[10px] font-semibold tracking-wide opacity-90">SQUADRA</span>
                    <span className="text-lg">✓</span>
                  </button>
                  <button onClick={() => recordAction(p.id, 'teamMiss')} className="w-20 h-12 rounded-md bg-rose-700 text-white font-bold active:scale-95 flex flex-col items-center justify-center leading-none">
                    <span className="text-[10px] font-semibold tracking-wide opacity-90">SQUADRA</span>
                    <span className="text-lg">✗</span>
                  </button>
                </div>
                <button
                  onClick={() => togglePlayerOnCourt(p.id)}
                  className="w-12 h-12 rounded-md bg-zinc-700 text-white text-xs font-medium active:scale-95"
                >
                  Esci
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-xl shadow px-3 py-2">
          <div className="flex items-center gap-2 mb-2">
            <h2 className="text-sm font-semibold flex-1">Panchina ({benchPlayers.length})</h2>
            <div className="flex gap-1">
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') addPlayer() }}
                placeholder="Nome / num"
                className="w-32 px-2 py-1 text-sm rounded-md border border-zinc-300 bg-white"
              />
              <button onClick={addPlayer} className="px-3 py-1 rounded-md bg-blue-600 text-white text-sm font-bold active:scale-95">
                +
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-1">
            {benchPlayers.map(p => (
              <div key={p.id} className="flex items-stretch">
                <button
                  onClick={() => togglePlayerOnCourt(p.id)}
                  className="flex-1 px-2 py-1 rounded-l-md bg-zinc-100 border border-zinc-300 text-left active:scale-95 min-w-0"
                >
                  <div className="font-bold text-sm truncate">{p.name}</div>
                  <div className="text-[10px] text-zinc-500 tabular-nums">{formatClock(p.timeOnCourtMs)}</div>
                </button>
                <button
                  onClick={() => removePlayer(p.id)}
                  className="w-6 rounded-r-md bg-zinc-200 border border-l-0 border-zinc-300 text-zinc-500 text-xs hover:text-red-500"
                  aria-label="Rimuovi"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-xl shadow px-3 py-2">
          <h2 className="text-sm font-semibold mb-1">Statistiche</h2>
          {state.players.length === 0 ? (
            <p className="text-zinc-500 italic text-sm">Aggiungi giocatori per vedere le statistiche.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left border-b border-zinc-200 text-zinc-600">
                    <th className="py-1 pr-2">Giocatore</th>
                    <th className="py-1 pr-2 tabular-nums">Tempo</th>
                    <th className="py-1 pr-2 tabular-nums">Solo</th>
                    <th className="py-1 pr-2 tabular-nums">%</th>
                    <th className="py-1 pr-2 tabular-nums">Squadra</th>
                    <th className="py-1 pr-2 tabular-nums">%</th>
                    <th className="py-1 pr-2 tabular-nums">Canestri</th>
                    <th className="py-1 pr-2 tabular-nums">Az tot</th>
                  </tr>
                </thead>
                <tbody>
                  {state.players.map(p => {
                    const soloTot = p.soloMade + p.soloMiss
                    const teamTot = p.teamMade + p.teamMiss
                    const soloPct = soloTot > 0 ? Math.round((p.soloMade / soloTot) * 100) : null
                    const teamPct = teamTot > 0 ? Math.round((p.teamMade / teamTot) * 100) : null
                    const baskets = p.soloMade + p.teamMade
                    const actions = soloTot + teamTot
                    return (
                      <tr key={p.id} className="border-b border-zinc-100">
                        <td className="py-1 pr-2 font-medium">
                          {p.name} {p.onCourt && <span className="text-green-600">●</span>}
                        </td>
                        <td className="py-1 pr-2 tabular-nums">{formatClock(livePlayingMs(p))}</td>
                        <td className="py-1 pr-2 tabular-nums">{p.soloMade}/{soloTot}</td>
                        <td className="py-1 pr-2 tabular-nums">{soloPct != null ? `${soloPct}%` : '—'}</td>
                        <td className="py-1 pr-2 tabular-nums">{p.teamMade}/{teamTot}</td>
                        <td className="py-1 pr-2 tabular-nums">{teamPct != null ? `${teamPct}%` : '—'}</td>
                        <td className="py-1 pr-2 tabular-nums font-bold">{baskets}</td>
                        <td className="py-1 pr-2 tabular-nums">{actions}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-zinc-300 font-bold">
                    <td className="py-1 pr-2">TOTALE</td>
                    <td></td>
                    <td className="py-1 pr-2 tabular-nums">
                      {state.players.reduce((a, p) => a + p.soloMade, 0)}/
                      {state.players.reduce((a, p) => a + p.soloMade + p.soloMiss, 0)}
                    </td>
                    <td></td>
                    <td className="py-1 pr-2 tabular-nums">
                      {state.players.reduce((a, p) => a + p.teamMade, 0)}/
                      {state.players.reduce((a, p) => a + p.teamMade + p.teamMiss, 0)}
                    </td>
                    <td></td>
                    <td className="py-1 pr-2 tabular-nums">
                      {state.players.reduce((a, p) => a + p.soloMade + p.teamMade, 0)}
                    </td>
                    <td className="py-1 pr-2 tabular-nums">
                      {state.players.reduce((a, p) => a + p.soloMade + p.soloMiss + p.teamMade + p.teamMiss, 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>

        <section className="bg-white rounded-xl shadow px-3 py-2 flex flex-wrap gap-2 items-center">
          <div className="text-xs text-zinc-500 flex-1">
            Auto-save attivo · eventi: {state.events.length}
          </div>
          <button onClick={handleRestore} className="px-3 py-2 rounded-lg bg-zinc-700 text-white text-sm font-medium active:scale-95">
            ⟲ Ripristina backup
          </button>
          <button onClick={handleResetStats} className="px-3 py-2 rounded-lg bg-amber-500 text-white text-sm font-medium active:scale-95">
            ↺ Reset stats
          </button>
          <button onClick={handleNewGame} className="px-3 py-2 rounded-lg bg-orange-600 text-white text-sm font-medium active:scale-95">
            🆕 Nuova partita
          </button>
          <button onClick={handleWipe} className="px-3 py-2 rounded-lg bg-red-800 text-white text-sm font-medium active:scale-95">
            🗑 Cancella tutto
          </button>
        </section>
      </div>
    </div>
  )
}
