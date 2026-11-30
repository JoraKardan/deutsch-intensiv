// Redarea unui cuvânt tăiat din audio-ul frazei (săptămânile cu timpi aliniați, vezi src/lib/words.ts).
// Tăietura fiecărui cuvânt (început, sfârșit, prelungire) e aleasă dinainte de tools/pick-cuts.py,
// care randează candidatele cu ACELEAȘI formule ca aici (clips_for) – modificările se fac în ambele locuri.

/** Tăietura unui cuvânt: început și sfârșit în secunde; `ext` = prelungim ultimul sunet. */
export interface WordCut {
  start: number
  end: number
  ext: boolean
}

export interface Clip {
  from: number // poziția în buffer (s)
  len: number // durata (s)
  at: number // momentul de start, relativ la începutul cuvântului (s)
  gain: number
  fadeIn: number
  fadeOut: number
}

const GRAIN = 0.04 // lungimea unei bucăți din prelungire
const HOP = 0.02
const GRAINS = 5 // ≈ +0,1 s
const ZONE = 0.07 // bucățile se iau din ultimele 70 ms ale cuvântului

/**
 * Bucata principală + (cu `ext`) prelungirea ultimului sunet: când cuvântul următor vine lipit
 * („bin ich”), tăietura ar lăsa fie un „n” retezat, fie începutul cuvântului următor („bină”);
 * atunci repetăm bucăți mici din ultimul sunet, suprapuse și stinse treptat.
 */
export function clipsFor({ start, end, ext }: WordCut): Clip[] {
  const dur = Math.max(0.05, end - start)
  // intrare rapidă (10 ms), stingere mai lungă (35 ms): sfârșitul sună mai puțin „tăiat”
  if (!ext) return [{ from: start, len: dur, at: 0, gain: 1, fadeIn: Math.min(0.01, dur / 5), fadeOut: Math.min(0.035, dur / 3) }]
  const clips: Clip[] = [{ from: start, len: dur, at: 0, gain: 1, fadeIn: Math.min(0.01, dur / 5), fadeOut: HOP }]
  const zoneEnd = start + dur
  const zoneStart = Math.max(start, zoneEnd - ZONE)
  const room = Math.max(0, zoneEnd - GRAIN - zoneStart)
  for (let k = 0; k < GRAINS; k++) {
    // poziții ușor diferite, ca să nu se audă o buclă mecanică
    const from = zoneEnd - GRAIN - (room ? (k * 0.011) % room : 0)
    clips.push({ from: Math.max(start, from), len: GRAIN, at: dur - HOP + k * HOP, gain: 0.9 * (1 - k / GRAINS), fadeIn: HOP, fadeOut: HOP })
  }
  return clips
}

/** Programează bucățile pe un context audio, începând la t0. Întoarce nodurile. */
export function scheduleWord(c: BaseAudioContext, buf: AudioBuffer, clips: Clip[], t0: number): AudioBufferSourceNode[] {
  return clips.map((x) => {
    const node = c.createBufferSource()
    node.buffer = buf
    const g = c.createGain()
    const at = t0 + x.at
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(x.gain, at + x.fadeIn)
    g.gain.setValueAtTime(x.gain, at + x.len - x.fadeOut)
    g.gain.linearRampToValueAtTime(0, at + x.len)
    node.connect(g).connect(c.destination)
    node.start(at, x.from, x.len)
    return node
  })
}
