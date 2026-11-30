// Tăieturile cuvintelor din fiecare fragment audio (generate de `npm run align` în content/words/).
// Pentru fiecare cuvânt din text (despărțit la spații):
//   t: [început, sfârșit] aliniat, în centisecunde (-1 = fără sunet);
//   c: tăietura aleasă de tools/pick-cuts.py: [început ms, sfârșit ms, prelungire 0/1] (-1 = fără sunet).
import type { WordCut } from './wordCut'

type WordFile = Record<string, { h: string; t: number[]; c?: number[] }>
const files = import.meta.glob<WordFile>('../../content/words/*.json', { eager: true, import: 'default' })

const cuts: Record<string, Record<string, number[]>> = {}
for (const [path, m] of Object.entries(files)) {
  const unit = path.split('/').pop()!.replace('.json', '')
  cuts[unit] = Object.fromEntries(Object.entries(m).flatMap(([id, x]) => (x.c ? [[id, x.c]] : [])))
}

/** Tăieturile există și se potrivesc cu textul (același număr de cuvinte)? */
export function hasWordTimes(lessonId: string, id: string, wordCount: number): boolean {
  return cuts[lessonId]?.[id]?.length === wordCount * 3
}

/** Tăietura cuvântului `i` din fragmentul `id`. */
export function wordCut(lessonId: string, id: string, i: number): WordCut | null {
  const c = cuts[lessonId]?.[id]
  if (!c || c[3 * i] === undefined || c[3 * i] < 0) return null
  return { start: c[3 * i] / 1000, end: c[3 * i + 1] / 1000, ext: c[3 * i + 2] === 1 }
}
