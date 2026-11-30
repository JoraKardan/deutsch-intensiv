// „Atinge un cuvânt → se aude doar cuvântul”, varianta cu fișiere separate (din săptămâna 3):
// fiecare cuvânt are audio propriu, rostit separat de naratoare (public/audio/words/<cheie>.m4a),
// generat o singură dată pentru tot cursul de `npm run audio -- words`.
// Săptămânile 1–2 (și Esențiale) taie cuvântul din audio-ul frazei (src/lib/words.ts).
// Fișier fără import.meta: îl folosesc și scripturile din tools/.

export const WORD_AUDIO_FROM_WEEK = 3
export const WORDS_UNIT = 'words'

/** Lecția folosește fișiere separate pentru cuvinte? */
export function usesWordAudio(lessonId: string): boolean {
  const m = /^w(\d+)-/.exec(lessonId)
  return !!m && Number(m[1]) >= WORD_AUDIO_FROM_WEEK
}

/** Cuvântul fără punctuație și fără ** (ex. „„Hafenblick“.” → „Hafenblick”); '' dacă nu e un cuvânt. */
export function wordText(token: string): string {
  return token.replaceAll('**', '').replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '')
}

/** Numele fișierului: litere mici, doar ASCII (ä → ae, ö → oe, ü → ue, ß → sz, ca „Masse” ≠ „Maße”). */
export function wordKey(token: string): string {
  return wordText(token)
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'sz')
    .normalize('NFKD')
    .replace(/[^a-z0-9-]/g, '')
}
