import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { play, playWord } from '../lib/audio'
import { hasWordTimes, wordCut } from '../lib/words'
import { usesWordAudio, wordKey, wordText, WORDS_UNIT } from '../lib/wordAudio'
import wordAudioKeys from '../../content/word-audio.json'

const wordFiles = new Set<string>(wordAudioKeys)

const LIT_KEY = 'deutsch-intensiv-lit'

/** Preferința „Mot-à-mot” (comună pentru Dialog și Expresii). */
export function useLitPref(): [boolean, (v: boolean) => void] {
  const [lit, setLit] = useState(() => {
    try {
      return localStorage.getItem(LIT_KEY) !== '0'
    } catch {
      return true
    }
  })
  const set = (v: boolean) => {
    setLit(v)
    try {
      localStorage.setItem(LIT_KEY, v ? '1' : '0')
    } catch {
      /* stocare indisponibilă */
    }
  }
  return [lit, set]
}

/** Textul german cu traducerea mot-à-mot sub fiecare cuvânt (`lit`: glose separate prin „|”). */
export function splitLit(de: string, lit: string): { w: string; g: string }[] | null {
  const words = de.trim().split(/\s+/)
  const gl = lit.split('|').map((x) => x.trim())
  if (words.length !== gl.length) return null
  // glosa goală = nume propriu (persoană, oraș, formație): arătăm numele în original, fără punctuație
  return words.map((w, i) => ({ w, g: gl[i] || w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '') }))
}

const bare = (w: string) => w.replace(/[^\p{L}\d-]/gu, '')

/** Cuvintele unui token, cu **bold** care poate trece peste mai multe cuvinte (starea e în `st`). */
function boldToken(tok: string, st: { bold: boolean }): ReactNode {
  return tok.split('**').map((p, j) => {
    if (j > 0) st.bold = !st.bold
    if (!p) return null
    return st.bold ? <strong key={j}>{p}</strong> : <Fragment key={j}>{p}</Fragment>
  })
}

interface Props {
  de: string
  /** mot-à-mot afișat sub cuvinte */
  lit?: string
  /** glosele arătate într-un balon la atingerea unui cuvânt (când mot-à-mot nu e afișat) */
  tapLit?: string
  /** fragmentul audio: cu el, fiecare cuvânt se poate asculta separat */
  lessonId?: string
  id?: string
  className?: string
}

/**
 * Textul german, cuvânt cu cuvânt: opțional cu mot-à-mot dedesubt; atingerea unui cuvânt îl redă doar pe el
 * (+ balon cu glosa). Sunetul: din săptămâna 3, fișierul separat al cuvântului (src/lib/wordAudio.ts);
 * altfel, cuvântul tăiat din audio-ul frazei (src/lib/words.ts).
 */
export function Interlinear({ de, lit, tapLit, lessonId, id, className = 'de' }: Props) {
  const raw = de.trim().split(/\s+/)
  const clean = raw.map((w) => w.replaceAll('**', ''))
  const parts = lit ? splitLit(clean.join(' '), lit) : null
  const tapGl = !parts && tapLit ? tapLit.split('|').map((x) => x.trim()) : null
  const tapOk = tapGl?.length === raw.length
  const ownFiles = !!lessonId && usesWordAudio(lessonId)
  const cuts = !!lessonId && !!id && hasWordTimes(lessonId, id, raw.length)
  const fileOf = (i: number) => (ownFiles && wordFiles.has(wordKey(raw[i])) ? wordKey(raw[i]) : null)
  const clickable = (i: number) => !!fileOf(i) || cuts
  const [on, setOn] = useState<number | null>(null)
  const [tip, setTip] = useState<{ i: number; right: boolean } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const tap = (i: number) => (e: React.MouseEvent) => {
    e.stopPropagation() // nu reda toată fraza (Say)
    if (tapOk && tapGl![i] && bare(tapGl![i]) !== bare(clean[i])) {
      // balonul se deschide spre interiorul ecranului
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
      setTip({ i, right: r.left + r.width / 2 > window.innerWidth / 2 })
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setTip(null), 2500)
    }
    const file = fileOf(i)
    const cut = file ? null : wordCut(lessonId!, id!, i)
    if (!file && !cut) return
    setOn(i)
    const done = () => setOn((x) => (x === i ? null : x))
    if (file) play(WORDS_UNIT, file, wordText(raw[i])).then(done)
    else playWord(lessonId!, id!, cut!).then(done)
  }

  const st = { bold: false }
  const word = (i: number) => {
    const content = boldToken(raw[i], st)
    if (!clickable(i)) return content
    return (
      <span
        className={`tw ${on === i ? 'on' : ''}`}
        role="button"
        onClick={tap(i)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            tap(i)(e as unknown as React.MouseEvent)
          }
        }}
        tabIndex={0}
      >
        {content}
        {tip?.i === i && <span className={`word-tip ${tip.right ? 'right' : ''}`}>{tapGl![i]}</span>}
      </span>
    )
  }

  // <span> (nu <div>): textul stă adesea într-un buton de redare (Say)
  if (parts)
    return (
      <span className={`${className} interlinear`}>
        {parts.map((p, i) => (
          <span key={i} className="w">
            <span>{word(i)}</span>
            <span className="gl">{p.g || ' '}</span>
          </span>
        ))}
      </span>
    )
  return (
    <span className={`${className} line-text`}>
      {raw.map((_, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          {word(i)}
        </Fragment>
      ))}
    </span>
  )
}
