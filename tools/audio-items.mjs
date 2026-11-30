// Lista fragmentelor audio (id, text, voce) pentru fiecare lecție și pentru pagina „Esențiale”.
// Folosită de gen-audio.mjs și align-words.mjs.
import { readdirSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { lessonTableClips } from '../src/lib/tableAudio.ts'
import { usesWordAudio, wordKey, wordText, WORDS_UNIT } from '../src/lib/wordAudio.ts'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LESSONS = join(ROOT, 'content', 'lessons')
export const DEFAULT_VOICE = 'eleven:Jane'

export const clean = (s) => s.replaceAll('**', '').replace(/\s+/g, ' ').trim()

export function items(lesson) {
  const list = []
  for (const l of lesson.dialog.lines) {
    const sp = lesson.dialog.speakers[l.speaker]
    list.push({ id: l.id, text: l.de, voice: sp?.voice ?? DEFAULT_VOICE })
  }
  for (const p of lesson.phrases) list.push({ id: p.id, text: p.de, voice: DEFAULT_VOICE })
  for (const p of lesson.pronunciation?.items ?? []) list.push({ id: p.id, text: p.de, voice: DEFAULT_VOICE })
  lesson.grammar.examples.forEach((e, i) => list.push({ id: `g${i + 1}`, text: e.de, voice: DEFAULT_VOICE }))
  for (const c of lessonTableClips(lesson)) list.push({ ...c, voice: DEFAULT_VOICE })
  return list.map((x) => ({ ...x, text: clean(x.text) }))
}

// Unitățile audio: fiecare lecție + pagina „Esențiale” (content/essentials.json → public/audio/essentials/).
export const units = readdirSync(LESSONS)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(LESSONS, f), 'utf8')))
  .map((lesson) => ({ id: lesson.id, list: items(lesson) }))
const essentials = JSON.parse(readFileSync(join(ROOT, 'content', 'essentials.json'), 'utf8'))
units.push({
  id: 'essentials',
  list: essentials.sections.flatMap((s) => s.items).map((x) => ({ id: x.id, text: clean(x.de), voice: DEFAULT_VOICE })),
})


// Cuvintele cu audio separat (din săptămâna WORD_AUDIO_FROM_WEEK, vezi src/lib/wordAudio.ts):
// fiecare cuvânt unic din replici, expresii, pronunție și exemplele de gramatică → public/audio/words/<cheie>.m4a.
export function wordList() {
  const seen = new Map() // cheie → textul rostit
  for (const lesson of units.filter((u) => usesWordAudio(u.id))) {
    for (const it of lesson.list) {
      if (/^t\d/.test(it.id)) continue // tabelele de gramatică au deja audio pe celule
      it.text.split(' ').forEach((tok, i) => {
        const key = wordKey(tok)
        if (!key) return
        // preferăm o apariție din mijlocul propoziției (majuscula arată dacă e substantiv)
        if (!seen.has(key) || (i > 0 && seen.get(key).first)) seen.set(key, { text: wordText(tok), first: i === 0 })
      })
    }
  }
  return [...seen].sort(([a], [b]) => a.localeCompare(b)).map(([id, x]) => ({ id, text: `${x.text}.`, voice: DEFAULT_VOICE })) // punctul: intonație de final, ca la un cuvânt spus separat
}
units.push({ id: WORDS_UNIT, list: wordList() })
