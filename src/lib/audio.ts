// Redare audio: DOAR fișierele generate de `npm run audio` (public/audio/<lecție>/<id>.m4a).
// Dacă un fișier nu se poate încărca, mai încercăm o dată, apoi anunțăm eroarea (onAudioError).
// Vocea robotică a browserului (speechSynthesis) NU se folosește nicăieri.
//
// Folosim UN SINGUR element <audio> pentru tot: Safari permite redarea automată
// (următoarea replică dintr-o secvență) doar pe un element deja „deblocat” de un click.

import { clipsFor, scheduleWord, type WordCut } from './wordCut'

let player: HTMLAudioElement | null = null
let pending: (() => void) | null = null // rezolvă promisiunea redării curente
let req = 0 // id-ul cererii curente; evenimentele vechi sunt ignorate
let seq = 0 // id-ul secvenței curente (Ascultă tot)

function getPlayer(): HTMLAudioElement {
  if (!player) {
    player = new Audio()
    player.preload = 'auto'
  }
  return player
}

export function audioUrl(lessonId: string, id: string) {
  return `${import.meta.env.BASE_URL}audio/${lessonId}/${id}.m4a`
}

// Viteza pentru 🐢: browserul încetinește audio fără să schimbe tonul vocii.
// (Vocile Premium din macOS aproape ignoră viteza cerută la generare.)
const SLOW_KEY = 'deutsch-intensiv-slow-rate'
export const SLOW_RATES = [0.5, 0.6, 0.7, 0.8, 0.9]

export function getSlowRate(): number {
  try {
    const v = Number(localStorage.getItem(SLOW_KEY))
    if (SLOW_RATES.includes(v)) return v
  } catch {
    /* stocare indisponibilă */
  }
  return 0.7
}

export function setSlowRate(v: number) {
  try {
    localStorage.setItem(SLOW_KEY, String(v))
  } catch {
    /* ignorăm */
  }
}

// Ascultătorii pentru erorile de încărcare (mesajul din interfață).
const errorListeners = new Set<() => void>()
export function onAudioError(cb: () => void): () => void {
  errorListeners.add(cb)
  return () => errorListeners.delete(cb)
}

/** Oprește orice sunet și închide promisiunea redării curente. */
function haltCurrent() {
  req++
  stopWord()
  const p = player
  if (p && !p.paused) p.pause()
  const done = pending
  pending = null
  done?.()
}

function playRaw(lessonId: string, id: string, text: string, slow: boolean): Promise<void> {
  haltCurrent()
  const mine = req
  const a = getPlayer()
  return new Promise<void>((resolve) => {
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      a.onended = null
      a.onerror = null
      if (pending === finish) pending = null
      resolve()
    }
    pending = finish
    a.onended = () => {
      if (mine === req) finish()
    }
    // Fișierul nu se încarcă (internet, lipsă): încă o încercare, apoi eroare și oprim secvența.
    let retried = false
    a.onerror = () => {
      if (mine !== req) return
      if (!retried) {
        retried = true
        a.src = `${audioUrl(lessonId, id)}?retry=${Date.now()}`
        a.play().catch(() => {
          /* ajunge din nou în onerror */
        })
        return
      }
      seq++
      errorListeners.forEach((cb) => cb())
      finish()
    }
    void text // textul nu mai e citit de browser; rămâne în semnătură pentru apelanți
    a.src = audioUrl(lessonId, id)
    // după schimbarea src, viteza revine la defaultPlaybackRate, așa că le setăm pe amândouă
    const rate = slow ? getSlowRate() : 1
    a.defaultPlaybackRate = rate
    a.playbackRate = rate
    a.preservesPitch = true
    a.currentTime = 0
    a.play().catch((e: DOMException) => {
      if (mine !== req) return // a fost întreruptă de o redare nouă – normal
      if (e.name === 'NotAllowedError') {
        // browserul a blocat redarea automată: oprim secvența, fără suprapuneri
        seq++
        finish()
      }
      // alte erori (ex. fișier lipsă) ajung în onerror
    })
  })
}

export function stopAll() {
  seq++
  haltCurrent()
}

export function play(lessonId: string, id: string, text: string, slow = false) {
  seq++
  return playRaw(lessonId, id, text, slow)
}

/** Redă mai multe fragmente la rând; se oprește la stopAll() sau la alt play(). */
export async function playSequence(
  lessonId: string,
  items: { id: string; text: string }[],
  slow: boolean,
  onItem?: (id: string | null) => void,
) {
  const mine = ++seq
  lastSequence = mine
  for (const it of items) {
    if (mine !== seq) break
    onItem?.(it.id)
    await playRaw(lessonId, it.id, it.text, slow)
    if (mine !== seq) break
    await new Promise((r) => setTimeout(r, slow ? 700 : 450))
  }
  // ștergem evidențierea, dacă între timp n-a pornit altă secvență
  if (lastSequence === mine) onItem?.(null)
}

let lastSequence = 0

// ---------- un singur cuvânt, tăiat din audio-ul frazei (timpii: src/lib/words.ts) ----------
// Web Audio (nu elementul <audio>): taie precis la milisecundă și face un fade scurt la capete,
// ca tăietura să nu pocnească. Fișierele decodate rămân în memorie (ultimele 30).

let ctx: AudioContext | null = null
let wordSrc: { nodes: AudioBufferSourceNode[]; done: () => void } | null = null
const buffers = new Map<string, Promise<AudioBuffer>>()

function stopWord() {
  const w = wordSrc
  wordSrc = null
  if (!w) return
  for (const n of w.nodes) {
    n.onended = null
    try {
      n.stop()
    } catch {
      /* deja oprit */
    }
  }
  w.done()
}

function getBuffer(c: AudioContext, url: string): Promise<AudioBuffer> {
  let b = buffers.get(url)
  if (!b) {
    b = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status))
        return r.arrayBuffer()
      })
      .then((data) => c.decodeAudioData(data))
    b.catch(() => buffers.delete(url))
    buffers.set(url, b)
    if (buffers.size > 30) buffers.delete(buffers.keys().next().value!)
  }
  return b
}

/** Redă un cuvânt tăiat din fragmentul `id` (vezi src/lib/wordCut.ts). Se apelează direct din click (Safari). */
export function playWord(lessonId: string, id: string, cut: WordCut): Promise<void> {
  seq++
  haltCurrent()
  const mine = req
  if (!ctx) {
    // iOS: fără asta, Web Audio tace când telefonul e pe silențios (elementul <audio> nu tace)
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    if (nav.audioSession) nav.audioSession.type = 'playback'
    ctx = new AudioContext()
  }
  const c = ctx
  void c.resume()
  return new Promise<void>((resolve) => {
    getBuffer(c, audioUrl(lessonId, id))
      .then((buf) => {
        if (mine !== req) return resolve()
        const nodes = scheduleWord(c, buf, clipsFor(cut), c.currentTime + 0.01)
        const last = nodes[nodes.length - 1]
        wordSrc = { nodes, done: resolve }
        last.onended = () => {
          if (wordSrc?.nodes === nodes) wordSrc = null
          resolve()
        }
      })
      .catch(() => {
        if (mine === req) errorListeners.forEach((cb) => cb())
        resolve()
      })
  })
}
