#!/usr/bin/env node
// Generează audio pentru lecții.
//   - vocile `eleven:<Nume>` → ElevenLabs prin CyHUB (cheia în .env: ELEVENLABS_API_KEY, CYHUB_API_URL;
//     vocile în tools/eleven-voices.mjs; max. 2 sarcini simultane, 120 cereri/min)
//   - vocile `de-DE-…Neural` → Azure Speech (cheia în .env: AZURE_SPEECH_KEY, AZURE_SPEECH_REGION; planul F0 ≈ 20 cereri/min)
//   - celelalte → vocile macOS (`say`)
// Rezultatul trece prin `afconvert` → .m4a (AAC 64 kbps).
//
//   npm run audio                 → toate lecțiile (sare peste fișierele deja generate)
//   npm run audio -- w01-1 w01-2  → doar lecțiile date (sau `essentials` pentru pagina Esențiale)
//   npm run audio -- --force      → regenerează tot
//   npm run audio -- --dry        → doar arată ce s-ar genera și costul aproximativ ElevenLabs
//
// Rezultat: public/audio/<lessonId>/<id>.m4a
// (Varianta rară 🐢 se obține în browser prin playbackRate — vocile Premium ignoră `say -r`.)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { lessonTableClips } from '../src/lib/tableAudio.ts'
import { ELEVEN_VOICES, ELEVEN_SETTINGS } from './eleven-voices.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const LESSONS = join(ROOT, 'content', 'lessons')
const OUT = join(ROOT, 'public', 'audio')

const RATE_NORMAL = 165 // cuvinte/minut (vocea implicită ~185)
const DEFAULT_VOICE = 'eleven:Jane'

if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'))
const AZ_KEY = process.env.AZURE_SPEECH_KEY
const AZ_REGION = process.env.AZURE_SPEECH_REGION
const isAzure = (v) => v.startsWith('de-DE-')
const isEleven = (v) => v.startsWith('eleven:')
const CY_KEY = process.env.ELEVENLABS_API_KEY
const CY_API = process.env.CYHUB_API_URL ?? 'https://api.cyhub.ai/v1'

const args = process.argv.slice(2)
const force = args.includes('--force')
const dry = args.includes('--dry')
const only = args.filter((a) => !a.startsWith('--'))

const installed = execFileSync('say', ['-v', '?'], { encoding: 'utf8' })
  .split('\n')
  .map((l) => l.match(/^(.+?)\s+de_DE\s/)?.[1]?.trim())
  .filter(Boolean)

// Dacă vocea cerută nu e instalată, alegem una apropiată.
function resolveVoice(v) {
  if (isEleven(v)) {
    if (!ELEVEN_VOICES[v.slice(7)]) throw new Error(`Vocea „${v}” nu e în tools/eleven-voices.mjs`)
    if (!CY_KEY) throw new Error(`Vocea „${v}” are nevoie de ELEVENLABS_API_KEY (cheia CyHUB) în .env`)
    return v
  }
  if (isAzure(v)) {
    if (!AZ_KEY || !AZ_REGION) throw new Error(`Vocea Azure „${v}” are nevoie de AZURE_SPEECH_KEY și AZURE_SPEECH_REGION în .env`)
    return v
  }
  if (installed.includes(v)) return v
  const base = v.split(' (')[0]
  const alt = installed.find((x) => x.startsWith(base)) ?? installed.find((x) => /Premium|Enhanced/.test(x)) ?? 'Anna'
  if (!warned.has(v)) {
    console.warn(`⚠ Vocea „${v}” nu e instalată — folosesc „${alt}”.`)
    warned.add(v)
  }
  return alt
}
const warned = new Set()

const clean = (s) => s.replaceAll('**', '').replace(/\s+/g, ' ').trim()

function items(lesson) {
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
let lastAzure = 0

// Pronunția cuvintelor pe care vocile Azure le citesc greșit (regionale, străine): IPA prin <phoneme>.
// Fragmentele care conțin aceste cuvinte primesc alt hash (LEX_VERSION), deci se regenerează doar ele.
const LEXICON = [[/\bMoin\b/g, 'mɔʏ̯n']]
const LEX_VERSION = 'lex1'
const hasLexicon = (text) => LEXICON.some(([re]) => new RegExp(re.source).test(text))
function ssmlText(text) {
  let out = xml(text)
  for (const [re, ipa] of LEXICON) out = out.replace(re, (w) => `<phoneme alphabet="ipa" ph="${ipa}">${w}</phoneme>`)
  return out
}

async function azureWav(text, voice, file) {
  const ssml = `<speak version="1.0" xml:lang="de-DE"><voice name="${voice}"><lang xml:lang="de-DE">${ssmlText(text)}</lang></voice></speak>`
  for (let attempt = 0; ; attempt++) {
    const wait = lastAzure + 3200 - Date.now() // F0: ~20 cereri/min
    if (wait > 0) await sleep(wait)
    lastAzure = Date.now()
    const res = await fetch(`https://${AZ_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': AZ_KEY,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
        'User-Agent': 'deutsch-intensiv',
      },
      body: ssml,
    })
    if (res.ok) return writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      process.stdout.write('⏳')
      await sleep(15000 * (attempt + 1))
      continue
    }
    throw new Error(`Azure ${res.status}: ${await res.text()}`)
  }
}

// ElevenLabs prin CyHUB: POST /tasks → GET /tasks/{id} până e gata → descărcăm MP3-ul.
async function cyhub(path, init = {}) {
  for (let attempt = 0; ; attempt++) {
    let res
    try {
      res = await fetch(path.startsWith('http') ? path : `${CY_API}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${CY_KEY}`, 'Content-Type': 'application/json' },
      })
    } catch (e) {
      // rețeaua a căzut (timeout, DNS…): așteptăm și reîncercăm
      if (attempt >= 30) throw e
      process.stdout.write('📡')
      await sleep(15000)
      continue
    }
    if (res.ok) return res
    const body = await res.text()
    const code = body.match(/"code":"([a-z_]+)"/)?.[1]
    if ((code === 'too_many_active' || code === 'rate_limited' || res.status >= 500) && attempt < 30) {
      process.stdout.write('⏳')
      await sleep(code === 'rate_limited' ? 65000 : 10000)
      continue
    }
    throw new Error(`CyHUB ${res.status}: ${body.slice(0, 300)}`)
  }
}
async function elevenMp3(text, voice, file) {
  const settings = { mode: 'text_to_dialogue', text, voice: ELEVEN_VOICES[voice.slice(7)], ...ELEVEN_SETTINGS }
  for (let attempt = 0; ; attempt++) {
    let task = await (await cyhub('/tasks', { method: 'POST', body: JSON.stringify({ model: 'elevenlabs', settings }) })).json()
    while (task.status === 'queued' || task.status === 'running') {
      await sleep(4000)
      task = await (await cyhub(`/tasks/${task.id}`)).json()
    }
    if (task.status === 'succeeded') {
      const a = task.result.artifacts[0]
      const res = await cyhub(new URL(a.download_path, CY_API).href)
      return writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    }
    if (attempt >= 2) throw new Error(`ElevenLabs „${text}”: ${JSON.stringify(task).slice(0, 300)}`)
  }
}

async function synth(text, voice, rate, file) {
  const ext = isEleven(voice) ? 'mp3' : isAzure(voice) ? 'wav' : 'aiff'
  const tmp = join(tmpdir(), `deutsch-${process.pid}-${Math.random().toString(36).slice(2)}.${ext}`)
  if (isEleven(voice)) await elevenMp3(text, voice, tmp)
  else if (isAzure(voice)) await azureWav(text, voice, tmp)
  else execFileSync('say', ['-v', voice, '-r', String(rate), '-o', tmp, '--', text])
  execFileSync('afconvert', [tmp, file, '-f', 'm4af', '-d', 'aac', '-b', '64000'])
  rmSync(tmp, { force: true })
}

// Unitățile audio: fiecare lecție + pagina „Esențiale” (content/essentials.json → public/audio/essentials/).
const units = readdirSync(LESSONS)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(join(LESSONS, f), 'utf8')))
  .map((lesson) => ({ id: lesson.id, list: items(lesson) }))
const essentials = JSON.parse(readFileSync(join(ROOT, 'content', 'essentials.json'), 'utf8'))
units.push({
  id: 'essentials',
  list: essentials.sections.flatMap((s) => s.items).map((x) => ({ id: x.id, text: clean(x.de), voice: DEFAULT_VOICE })),
})

let made = 0
const dryTotal = { clips: 0, rub: 0, chars: 0 }
let skipped = 0
for (const unit of units) {
  if (only.length && !only.includes(unit.id)) continue
  const dir = join(OUT, unit.id)
  mkdirSync(dir, { recursive: true })
  const manifestPath = join(dir, 'manifest.json')
  const manifest = !force && existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {}
  const list = unit.list
  process.stdout.write(`${unit.id}: `)
  const jobs = []
  for (const it of list) {
    const voice = resolveVoice(it.voice)
    const name = it.id
    const lex = isAzure(voice) && hasLexicon(it.text) ? `|${LEX_VERSION}` : ''
    const engine = isEleven(voice) ? `el|${JSON.stringify(ELEVEN_SETTINGS)}` : isAzure(voice) ? 'az' : RATE_NORMAL
    const hash = createHash('sha1').update(`${it.text}|${voice}|${engine}${lex}`).digest('hex').slice(0, 12)
    const file = join(dir, `${name}.m4a`)
    if (manifest[name] === hash && existsSync(file)) skipped++
    else jobs.push({ it, voice, name, hash, file })
  }
  if (dry) {
    const el = jobs.filter((j) => isEleven(j.voice))
    const rub = el.reduce((s, j) => s + Math.max(1, Math.ceil(j.it.text.length / 60)), 0)
    dryTotal.clips += jobs.length
    const chars = el.reduce((s, j) => s + j.it.text.length, 0)
    dryTotal.rub += rub
    dryTotal.chars += chars
    process.stdout.write(`${jobs.length} de generat (ElevenLabs: ${el.length}, ${chars} caractere, ~${rub} ₽)\n`)
    continue
  }
  // ElevenLabs: 2 sarcini în paralel (limita CyHUB); Azure și macOS: pe rând.
  const eleven = jobs.filter((j) => isEleven(j.voice))
  const rest = jobs.filter((j) => !isEleven(j.voice))
  const run = async (queue) => {
    for (let j; (j = queue.shift()); ) {
      await synth(j.it.text, j.voice, isAzure(j.voice) || isEleven(j.voice) ? 0 : RATE_NORMAL, j.file)
      manifest[j.name] = j.hash
      writeFileSync(manifestPath, JSON.stringify(manifest, null, 1))
      made++
      process.stdout.write('.')
    }
  }
  await Promise.all([run(eleven), run(eleven), run(rest)])
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 1))
  process.stdout.write(` ${list.length} fragmente\n`)
}
if (dry) console.log(`Total: ${dryTotal.clips} fragmente, ${dryTotal.chars} caractere, ~${dryTotal.rub} ₽ (estimare: ~1 ₽ la 60 de caractere, min. 1 ₽).`)
else console.log(`Gata: ${made} fișiere noi, ${skipped} existente.`)
