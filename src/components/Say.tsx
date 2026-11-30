// Audio „click pe text”: textul german e el însuși butonul (▶ mic în față), ca în tabelele de gramatică.
// Redarea rară (🐢) e un buton mic separat.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { play } from '../lib/audio'
import { t } from '../lib/i18n'
import { Interlinear } from './Interlinear'

interface Props {
  lessonId: string
  id: string
  text: string
  children?: ReactNode
  className?: string
  /** evidențiat din afară (ex. replica redată de „Ascultă tot”) */
  active?: boolean
}

/**
 * Textul german ca buton de redare: un click oriunde (sau pe ▶) redă fraza întreagă.
 * Dacă cuvintele au timpi (content/words/), un click pe un cuvânt redă doar cuvântul.
 */
export function Say({ lessonId, id, text, children, className = '', active }: Props) {
  const [playing, setPlaying] = useState(false)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
    },
    [],
  )
  const on = playing || active
  const playAll = () => {
    setPlaying(true)
    play(lessonId, id, text).then(() => alive.current && setPlaying(false))
  }
  // <span role="button">, nu <button>: în interior sunt cuvintele, care sunt și ele clicabile
  return (
    <span
      role="button"
      tabIndex={0}
      className={`say ${on ? 'playing' : ''} ${className}`}
      onClick={playAll}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          playAll()
        }
      }}
    >
      <span className="say-icon" aria-hidden="true">
        ▶
      </span>
      <span className="say-text">{children ?? <Interlinear de={text} lessonId={lessonId} id={id} className="" />}</span>
    </span>
  )
}

/** Butonul mic pentru redarea rară. */
export function SlowButton({ lessonId, id, text }: { lessonId: string; id: string; text: string }) {
  return (
    <button type="button" className="slow-btn" title={t.audio.slow} aria-label={t.audio.slow} onClick={() => play(lessonId, id, text, true)}>
      🐢
    </button>
  )
}
