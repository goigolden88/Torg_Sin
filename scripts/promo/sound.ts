// Звук ролика (scripts/promo.ts — вход): музыка и голос за кадром.
// Музыка — своя, считается здесь же по нотам (чужих записей нет — прав ни у кого спрашивать не надо):
// 108 ударов в минуту, ре мажор, четыре аккорда по кругу — клавиши, бас, простая мелодия, мягкие барабаны.
// Голос — программа Piper с русским голосом «Ирина» (как поставить — docs/ролик/сценарий.md), текст —
// VOICE ниже, по дублям; нет Piper — ролик выходит с одной музыкой и предупреждением.
// Сведение — ffmpeg: музыка приглушается под голосом, громкость итога — −14 LUFS.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FADE, run, startsOf } from './film.ts'
import type { Take } from './phone.ts'

// ─── Текст за кадром ─────────────────────────────────────────────────────────

// Реплика начинается с началом дубля (имя — Take.name) и может идти поверх следующих. Не читает подписи,
// а дополняет их. Знак ударения (́ после гласной) — где движок ошибается: проверяется по строке
// «звуки» в выводе съёмки (ударный слог отмечен ˈ)
export const VOICE: Record<string, string> = {
  hook: 'Поспорили в чате? Через неделю никто не вспомнит, кто на что ставил.',
  create: 'В Торгси́не всё под запись. Создай комнату — и кинь ссылку в чат.',
  'join-ask': 'Друзья заходят по ссылке, а впускаешь только своих.',
  pool: 'Пул: все ставят в общий банк, а коэффициент считается сам.',
  'pari-offer': 'Или пари один на один — с любым коэффициентом.',
  'pari-counter': 'Не нравится три к одному? Предложи встречное.',
  'pari-accept': 'По рука́м — пари записано.',
  'outcome-marks': 'Кто выиграл — отмечают сами спорщики. Не сошлись? Решает гарант.',
  'court-appeal': 'А если и с ним не согласен — суд присяжных, по жребию.',
  'settle-pay': 'Расчёт покажет, кто кому сколько должен. Отдал — отметь, друг подтвердит.',
  'rooms-menu': 'Комнат — сколько угодно: дача, футбол, офис. А все дела́ — в одной сводке.',
  'more-auction': 'Ещё есть торги, лоты, общий выбор и комнаты на очки.',
  end: 'Денег в приложении нет — только учёт споров. Зови друзей!',
}

const VOICE_DIR = join('promo', 'voice') // сюда ставится Piper и голос (docs/ролик/сценарий.md)
const MODEL = 'ru-irinia-medium.onnx'
const TEMPO = 0.92 // длина звуков: меньше — быстрее речь
const LEAD = 0.25 // голос вступает через столько секунд после начала дубля
const GAP = 0.3 // тишина между репликами, не меньше

export type Line = { take: string; text: string; file: string; seconds: number }

// Длина WAV (16 бит) по заголовку
async function wavSeconds(file: string): Promise<number> {
  const data = await readFile(file)
  const rate = data.readUInt32LE(28) // байт в секунду
  const at = data.indexOf('data', 12, 'latin1')
  return (data.length - at - 8) / rate
}

// Реплики дублей → WAV. Нет Piper или голоса — пустой список и предупреждение: ролик выйдет без голоса
export async function speak(takes: Take[], dir: string): Promise<Line[]> {
  const python = process.env.PROMO_PYTHON ?? (existsSync(join(VOICE_DIR, 'venv/bin/python')) ? join(VOICE_DIR, 'venv/bin/python') : 'python3')
  const model = process.env.PROMO_VOICE ?? join(VOICE_DIR, MODEL)
  const lines: Line[] = takes.filter((t) => VOICE[t.name]).map((t) => ({ take: t.name, text: VOICE[t.name], file: join(dir, `voice-${t.name}.wav`), seconds: 0 }))
  if (!lines.length) return []
  if (!existsSync(model)) {
    console.warn(`ВНИМАНИЕ: нет голоса ${model} — ролик будет без голоса, с одной музыкой (как поставить — docs/ролик/сценарий.md)`)
    return []
  }
  await mkdir(dir, { recursive: true })
  const list = join(dir, 'voice.json')
  await writeFile(list, JSON.stringify(lines))
  try {
    const heard = await new Promise<string>((resolve, reject) => {
      const child = spawn(python, ['-W', 'ignore', 'scripts/promo/say.py', model, list, String(TEMPO)], { stdio: ['ignore', 'pipe', 'pipe'] })
      let out = ''
      let err = ''
      child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
      child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()))
      child.on('error', () => reject(new Error(`не запустился ${python}`)))
      child.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').slice(-2).join(' ')))))
    })
    console.log(heard.trimEnd())
  } catch (error) {
    console.warn(`ВНИМАНИЕ: голос не записался (${error instanceof Error ? error.message : error}) — ролик будет без голоса, с одной музыкой`)
    return []
  }
  for (const line of lines) line.seconds = await wavSeconds(line.file)
  return lines
}

// Реплика не должна наезжать на следующую: не помещается — дубль перед следующей репликой держит последний
// кадр дольше (и свою последнюю подпись). Последняя реплика должна кончиться до затемнения
export function fit(takes: Take[], lines: Line[]): void {
  const voiced = takes.map((t, i) => (lines.some((l) => l.take === t.name) ? i : -1)).filter((i) => i >= 0)
  voiced.forEach((from, n) => {
    const line = lines.find((l) => l.take === takes[from].name) as Line
    const until = n + 1 < voiced.length ? voiced[n + 1] : takes.length
    const last = until === takes.length
    let room = -LEAD - (last ? 0.6 : GAP)
    for (let i = from; i < until; i++) room += takes[i].duration - (last && i === until - 1 ? 0 : FADE)
    const lack = line.seconds - room
    if (lack <= 0) return
    const take = takes[until - 1]
    for (const caption of take.captions) if (caption.to > take.duration - 0.1) caption.to += lack
    take.duration += lack
    console.log(`  голос: реплике «${line.take}» (${line.seconds.toFixed(1)} с) не хватило ${lack.toFixed(1)} с — дубль ${take.name} продлён`)
  })
}

// ─── Музыка ──────────────────────────────────────────────────────────────────

const RATE = 44100
const BPM = 108
const BEAT = 60 / BPM
const BAR = 4 * BEAT
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)

// Аккорды по тактам: ре мажор — си минор — соль мажор — ля мажор (бас, три ноты клавиш)
const CHORDS: { bass: number; keys: number[] }[] = [
  { bass: 38, keys: [62, 66, 69] },
  { bass: 35, keys: [59, 62, 66] },
  { bass: 43, keys: [59, 62, 67] },
  { bass: 45, keys: [61, 64, 69] },
]
// Мелодия на четыре такта, две фразы по очереди: [такт, доля, нота, длина в долях]
const TUNES: [number, number, number, number][][] = [
  [[0, 0, 78, 1], [0, 1, 81, 0.5], [0, 1.5, 83, 1], [0, 2.5, 81, 1.5], [1, 0, 78, 1], [1, 1, 76, 1], [1, 2, 74, 2],
   [2, 0, 71, 1], [2, 1, 74, 0.5], [2, 1.5, 76, 1], [2, 2.5, 74, 1.5], [3, 0, 76, 1], [3, 1, 78, 1], [3, 2, 76, 1], [3, 3, 81, 1]],
  [[0, 0.5, 81, 0.5], [0, 1, 78, 1], [0, 2.5, 74, 0.5], [0, 3, 78, 1], [1, 0.5, 78, 0.5], [1, 1, 74, 1], [1, 2.5, 71, 1.5],
   [2, 0.5, 79, 0.5], [2, 1, 74, 1], [2, 2.5, 71, 0.5], [2, 3, 74, 1], [3, 0, 73, 1], [3, 1, 76, 1], [3, 2, 81, 2]],
]

// Музыка на seconds секунд → WAV (стерео, 16 бит). Вступление — два такта клавиш, дальше — с басом и
// барабанами; мелодия — через четыре такта, чтобы не спорить с голосом; в конце звук уходит
export async function compose(seconds: number, file: string): Promise<void> {
  const total = Math.ceil((seconds + 0.5) * RATE)
  const left = new Float32Array(total)
  const right = new Float32Array(total)
  let seed = 20261217
  const noise = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 31 - 1)

  // Нота: wave(t) — звук одной ноты с её огибающей, t — секунды от начала; pan −1…1
  const put = (at: number, length: number, gain: number, pan: number, wave: (t: number) => number) => {
    const from = Math.round(at * RATE)
    const count = Math.round(length * RATE)
    const l = gain * Math.sqrt((1 - pan) / 2)
    const r = gain * Math.sqrt((1 + pan) / 2)
    for (let i = 0; i < count && from + i < total; i++) {
      const t = i / RATE
      const edge = Math.min(1, t / 0.004, (length - t) / 0.03) // без щелчков на краях
      const v = wave(t) * edge
      left[from + i] += v * l
      right[from + i] += v * r
    }
  }
  const TAU = 2 * Math.PI
  const keys = (at: number, midi: number, beats: number, gain: number, pan: number) => {
    const f = hz(midi)
    put(at, beats * BEAT + 0.25, gain, pan, (t) => (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * 2 * f * t) * Math.exp(-6 * t) + 0.1 * Math.sin(TAU * 3 * f * t) * Math.exp(-9 * t)) * Math.exp(-3.4 * t))
  }
  const pad = (at: number, midi: number, gain: number, pan: number) => {
    const f = hz(midi)
    put(at, BAR, gain, pan, (t) => (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 1.004 * t)) * Math.min(1, t / 0.5) * Math.min(1, (BAR - t) / 0.4))
  }
  const bass = (at: number, midi: number, beats: number, gain: number) => {
    const f = hz(midi)
    put(at, beats * BEAT, gain, 0, (t) => Math.tanh(1.6 * (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * 2 * f * t))) * Math.exp(-2.2 * t))
  }
  const bell = (at: number, midi: number, beats: number, gain: number, pan: number) => {
    const f = hz(midi)
    put(at, beats * BEAT + 0.3, gain, pan, (t) => (Math.sin(TAU * f * t) + 0.45 * Math.sin(TAU * 4 * f * t) * Math.exp(-22 * t)) * Math.exp(-6.5 * t))
  }
  const kick = (at: number, gain: number) =>
    put(at, 0.28, gain, 0, (t) => Math.sin(TAU * (48 * t + ((110 - 48) / 28) * (1 - Math.exp(-28 * t)))) * Math.exp(-13 * t))
  // Шум через простые фильтры: low — срез низа (0…1, больше — тоньше звук), smooth — сглаживание верха
  const hiss = (at: number, length: number, gain: number, pan: number, decay: number, low: number, smooth: number) => {
    let slow = 0
    let soft = 0
    put(at, length, gain, pan, (t) => {
      const n = noise()
      slow += low * (n - slow)
      soft += smooth * (n - slow - soft)
      return soft * Math.exp(-decay * t)
    })
  }

  const bars = Math.ceil(seconds / BAR)
  for (let bar = 0; bar < bars; bar++) {
    const at = bar * BAR
    const chord = CHORDS[bar % 4]
    const intro = bar < 2
    const breath = bar % 8 === 7 // в конце каждой восьмёрки барабаны на полтакта замолкают
    // Клавиши: три коротких аккорда в такт и тихая подложка
    for (const [beat, gain] of [[0, 0.23], [1.5, 0.17], [3, 0.15]] as const) chord.keys.forEach((midi, n) => keys(at + beat * BEAT, midi, 0.75, gain, (n - 1) * 0.35))
    chord.keys.forEach((midi, n) => pad(at, midi, 0.045, (1 - n) * 0.5))
    for (let eighth = 0; eighth < 8; eighth++) {
      if (breath && eighth >= 4) break
      hiss(at + eighth * BEAT / 2, 0.06, eighth % 2 ? 0.1 : 0.06, 0.25, 70, 0.75, 0.9)
    }
    if (intro) continue
    for (const [beat, midi, beats] of [[0, chord.bass, 1.3], [1.5, chord.bass, 0.5], [2, chord.bass, 1.2], [3.5, chord.bass + 7, 0.5]] as const) bass(at + beat * BEAT, midi, beats, 0.27)
    for (const beat of breath ? [0] : [0, 2, 2.5]) kick(at + beat * BEAT, beat === 2.5 ? 0.25 : 0.45)
    for (const beat of breath ? [1] : [1, 3]) hiss(at + beat * BEAT, 0.16, 0.5, -0.1, 30, 0.25, 0.5)
    // Мелодия: четыре такта играет, четыре молчит; фразы — по очереди
    const block = Math.floor((bar - 2) / 4)
    if (bar >= 2 && block % 2 === 0) {
      for (const [inBar, beat, midi, beats] of TUNES[(block / 2) % 2]) if (inBar === (bar - 2) % 4) bell(at + beat * BEAT, midi, beats, 0.15, 0.2)
    }
  }
  // Громкость: мягкий ограничитель, пик — 0,7; в конце звук уходит за 1,8 с
  let peak = 0
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(Math.tanh(left[i])), Math.abs(Math.tanh(right[i])))
  const out = Buffer.alloc(44 + total * 4)
  out.write('RIFF', 0, 'latin1')
  out.writeUInt32LE(36 + total * 4, 4)
  out.write('WAVEfmt ', 8, 'latin1')
  out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20)
  out.writeUInt16LE(2, 22)
  out.writeUInt32LE(RATE, 24)
  out.writeUInt32LE(RATE * 4, 28)
  out.writeUInt16LE(4, 32)
  out.writeUInt16LE(16, 34)
  out.write('data', 36, 'latin1')
  out.writeUInt32LE(total * 4, 40)
  for (let i = 0; i < total; i++) {
    const t = i / RATE
    const fade = Math.min(1, t / 0.05, Math.max(0, (seconds - t) / 1.8))
    const k = (0.7 / peak) * fade * 32767
    out.writeInt16LE(Math.round(Math.tanh(left[i]) * k), 44 + i * 4)
    out.writeInt16LE(Math.round(Math.tanh(right[i]) * k), 46 + i * 4)
  }
  await writeFile(file, out)
}

// ─── Сведение ────────────────────────────────────────────────────────────────

const TARGET = 'I=-14:TP=-1.5:LRA=11'

// Картинка + звук → mp4. filters(first) — схема звука с итогом [mix]; first — номер первого входа звука
// (при замере громкости картинки нет — 0, при записи она идёт первой — 1). Громкость — в два прохода:
// замер, затем ровное усиление до −14 LUFS
async function master(video: string, inputs: string[], filters: (first: number) => string, seconds: number, out: string): Promise<void> {
  const measured = await new Promise<string>((resolve, reject) => {
    const args = ['-hide_banner', '-nostats', ...inputs, '-filter_complex', `${filters(0)};[mix]loudnorm=${TARGET}:print_format=json[out]`, '-map', '[out]', '-t', seconds.toFixed(3), '-f', 'null', '-']
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()))
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve(err) : reject(new Error('ffmpeg (замер громкости):\n' + err.slice(-1200)))))
  })
  const m = JSON.parse(measured.slice(measured.lastIndexOf('{'))) as Record<string, string>
  const norm = `loudnorm=${TARGET}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
  await run('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', video, ...inputs, '-filter_complex', `${filters(1)};[mix]${norm},aresample=44100[out]`,
    '-map', '0:v', '-map', '[out]', '-t', seconds.toFixed(3), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out,
  ])
}

// Готовая картинка → ролик с одной музыкой (musicOut) и, если есть реплики, ролик с голосом и музыкой (out);
// реплик нет — out тоже с одной музыкой
export async function score(video: string, takes: Take[], lines: Line[], seconds: number, dir: string, out: string, musicOut: string): Promise<void> {
  const music = join(dir, 'music.wav')
  await compose(seconds, music)
  await master(video, ['-i', music], (first) => `[${first}:a]volume=0.9[mix]`, seconds, musicOut)
  if (!lines.length) {
    await writeFile(out, await readFile(musicOut))
    return
  }
  const starts = startsOf(takes)
  const inputs = ['-i', music, ...lines.flatMap((l) => ['-i', l.file])]
  const mixed = (first: number) => {
    const parts = lines.map((line, n) => {
      const at = Math.round((starts[takes.findIndex((t) => t.name === line.take)] + LEAD) * 1000)
      return `[${first + n + 1}:a]aresample=44100,highpass=f=85,aformat=channel_layouts=stereo,adelay=${at}:all=1[v${n}]`
    })
    return [
      ...parts,
      `${lines.map((_, n) => `[v${n}]`).join('')}amix=inputs=${lines.length}:normalize=0:dropout_transition=0,acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=3,volume=0.8,asplit[say][key]`,
      // Музыка под голосом уходит вниз и возвращается в паузах
      `[${first}:a]volume=0.42[bed]`,
      `[bed][key]sidechaincompress=threshold=0.04:ratio=4:attack=20:release=450[duck]`,
      `[duck][say]amix=inputs=2:normalize=0:dropout_transition=0[mix]`,
    ].join(';')
  }
  await master(video, inputs, mixed, seconds, out)
}
