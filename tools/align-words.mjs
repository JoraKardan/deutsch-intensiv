#!/usr/bin/env node
// „Atinge un cuvânt → se aude doar cuvântul”: cuvântul se taie din audio-ul frazei.
// Local și gratuit, în doi pași:
//   1. tools/align-words.py – aliniere forțată (torchaudio MMS_FA): unde începe și se termină fiecare cuvânt;
//   2. tools/pick-cuts.py – pentru fiecare cuvânt încearcă ~10 tăieturi și o păstrează pe cea care sună
//      cel mai curat (scor dat de același model).
//
//   npm run align                 → toate lecțiile (doar fragmentele noi sau regenerate)
//   npm run align -- w01-1 w01-2  → doar lecțiile date (sau `essentials`)
//   npm run align -- --force      → refă tot
//   npm run align -- --recut      → păstrează alinierea, refă doar alegerea tăieturilor
//
// Prima instalare (o singură dată):
//   brew install ffmpeg
//   python3 -m venv tools/.venv && tools/.venv/bin/pip install "torch==2.8.*" "torchaudio==2.8.*"
//   modelul (1,2 GB): curl -L -o ~/.cache/torch/hub/checkpoints/model.pt \
//     https://dl.fbaipublicfiles.com/mms/torchaudio/ctc_alignment_mling_uroman/model.pt
//
// Rezultat: content/words/<lecție>.json = { "d4": { "h": <hash din manifest.json>, "t": [...], "c": [...] } }
//   t: câte o pereche [început, sfârșit] în centisecunde pentru fiecare cuvânt din text (despărțit la spații);
//   c: câte un triplet [început ms, sfârșit ms, prelungire 0/1] = tăietura aleasă; -1 = „cuvânt” fără sunet („–”).
// Doar fragmentele cu cel puțin două cuvinte (fără tabele).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cpus } from 'node:os'
import { units } from './audio-items.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const AUDIO = join(ROOT, 'public', 'audio')
const OUT = join(ROOT, 'content', 'words')
const PY = join(ROOT, 'tools', '.venv', 'bin', 'python')

const args = process.argv.slice(2)
const force = args.includes('--force')
const recut = args.includes('--recut')
const only = args.filter((a) => !a.startsWith('--'))

if (!existsSync(PY)) {
  console.error('Lipsește mediul Python: vezi „Prima instalare” în tools/align-words.mjs.')
  process.exit(1)
}
mkdirSync(OUT, { recursive: true })

/** Rulează un script Python cu lista de sarcini pe stdin; întoarce liniile JSON de la stdout. */
function runPy(script, jobs, pyArgs = []) {
  return new Promise((resolve, reject) => {
    const p = spawn(PY, [join(ROOT, 'tools', script), ...pyArgs], { stdio: ['pipe', 'pipe', 'inherit'] })
    let out = ''
    p.stdout.on('data', (d) => {
      out += d
      process.stdout.write('.'.repeat(String(d).split('\n').length - 1))
    })
    p.on('error', reject)
    p.on('close', (code) =>
      code === 0 ? resolve(out.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))) : reject(new Error(`${script}: cod ${code}`)),
    )
    p.stdin.end(JSON.stringify(jobs))
  })
}

// ---- 1. alinierea ----
const data = {} // unit → { id → { h, t, c? } }
const order = {} // unit → ordinea id-urilor
const cutJobs = []
let aligned = 0
let kept = 0
for (const unit of units) {
  if (only.length && !only.includes(unit.id)) continue
  const manifestPath = join(AUDIO, unit.id, 'manifest.json')
  if (!existsSync(manifestPath)) continue
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const outPath = join(OUT, `${unit.id}.json`)
  const old = !force && existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : {}
  const result = {}
  const jobs = []
  for (const it of unit.list) {
    const words = it.text.split(' ')
    const file = join(AUDIO, unit.id, `${it.id}.m4a`)
    if (it.id.startsWith('t') || words.length < 2 || !manifest[it.id] || !existsSync(file)) continue
    if (old[it.id]?.h === manifest[it.id]) {
      result[it.id] = { ...old[it.id] }
      if (recut) delete result[it.id].c
    } else jobs.push({ key: it.id, file, words })
  }
  if (jobs.length) {
    process.stdout.write(`${unit.id}: aliniere ${jobs.length} `)
    for (const { key, t } of await runPy('align-words.py', jobs)) {
      result[key] = { h: manifest[key], t: t.flatMap((x) => (x ? x.map((s) => Math.round(s * 100)) : [-1, -1])) }
      aligned++
    }
    process.stdout.write('\n')
  }
  for (const it of unit.list) {
    const r = result[it.id]
    if (!r) continue
    if (r.c) kept++
    else cutJobs.push({ key: `${unit.id}/${it.id}`, file: join(AUDIO, unit.id, `${it.id}.m4a`), words: it.text.split(' '), t: r.t })
  }
  data[unit.id] = result
  order[unit.id] = unit.list.map((x) => x.id).filter((id) => result[id])
}

// ---- 2. alegerea tăieturilor (în paralel) ----
if (cutJobs.length) {
  const workers = Math.max(1, Math.min(5, Math.floor(cpus().length / 3)))
  console.log(`Tăieturi: ${cutJobs.length} fragmente, ${workers} procese (un punct = un fragment)`)
  const chunks = Array.from({ length: workers }, (_, k) => cutJobs.filter((_, j) => j % workers === k))
  const done = (await Promise.all(chunks.map((ch) => runPy('pick-cuts.py', ch, ['2'])))).flat()
  process.stdout.write('\n')
  for (const r of done) {
    const [unit, id] = r.key.split('/')
    data[unit][id].c = r.c.flatMap((x) => x ?? [-1, -1, -1])
  }
}

// ---- 3. scrierea ----
for (const [unit, result] of Object.entries(data)) {
  // aceeași ordine ca în lecție; o linie pe fragment (diff-uri mici în git)
  const body = order[unit].map((id) => `${JSON.stringify(id)}: ${JSON.stringify(result[id])}`).join(',\n ')
  writeFileSync(join(OUT, `${unit}.json`), `{\n ${body}\n}\n`)
}
const missing = Object.values(data).flatMap((r) => Object.values(r)).filter((x) => !x.c).length
console.log(`Gata: ${aligned} aliniate, ${cutJobs.length - missing} tăieturi noi, ${kept} neschimbate${missing ? `, ⚠ ${missing} fără tăietură` : ''}.`)
