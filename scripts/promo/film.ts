// Монтаж ролика (scripts/promo.ts — вход): картинки кадра (фон с рамкой телефона, плашки подписей,
// заставки) рисует тот же Chrome из HTML — шрифт и цвета как у сайта, без drawtext; дубли собирает ffmpeg:
// кадры записи → 30 кадров/с, экран телефона — в рамку на фоне, подписи — поверх с проявлением,
// дубли — встык с коротким наплывом. Звук (музыка и голос) — sound.ts.
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sleep, type Cdp } from '../shots/common.ts'
import type { Take } from './phone.ts'

export const FRAME = { width: 1080, height: 1920, fps: 30 }
// Экран телефона в кадре (390 × 844 точки, увеличен в 1,836 раза) и скругление его углов
const BOX = { x: 182, y: 336, width: 716, height: 1550, radius: 46 }
export const FADE = 0.3 // наплыв между дублями, с
const COLORS = { night: '#11141c', deep: '#1b2233', gold: '#e3b341', light: '#fade8c', ink: '#0d1117', paper: '#ffffff' }
const FONT = `Inter, Roboto, system-ui, sans-serif`

// ─── Картинки: HTML → PNG с прозрачным фоном ─────────────────────────────────

export class Painter {
  private cdp: Cdp
  private session: string

  private constructor(cdp: Cdp, session: string) {
    this.cdp = cdp
    this.session = session
  }

  static async open(cdp: Cdp): Promise<Painter> {
    // Своё хранилище — мимо cdp.createContext: его контексты сцена закрывает за собой, а художник нужен до конца
    const { browserContextId } = await cdp.send<{ browserContextId: string }>('Target.createBrowserContext')
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', browserContextId })
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    await cdp.send('Page.enable', {}, sessionId)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: FRAME.width, height: FRAME.height, deviceScaleFactor: 1, mobile: false }, sessionId)
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId)
    return new Painter(cdp, sessionId)
  }

  async load(body: string): Promise<void> {
    const html = `<!doctype html><meta charset="utf-8"><style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { width: ${FRAME.width}px; height: ${FRAME.height}px; overflow: hidden; background: transparent; font-family: ${FONT}; }
    </style>${body}`
    await this.cdp.send('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(html).toString('base64') }, this.session)
    await sleep(250)
    await this.cdp.send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', awaitPromise: true }, this.session)
  }

  async shot(format: 'png' | 'jpeg' = 'png'): Promise<Buffer> {
    const { data } = await this.cdp.send<{ data: string }>(
      'Page.captureScreenshot',
      format === 'png' ? { format } : { format, quality: 93, optimizeForSpeed: true },
      this.session,
    )
    return Buffer.from(data, 'base64')
  }

  async paint(body: string, file: string): Promise<string> {
    await this.load(body)
    await sleep(120)
    await writeFile(file, await this.shot())
    return file
  }

  // Заставка: страница с CSS-анимацией (её запускает класс go на body) — дубль во весь кадр. Анимация
  // стоит на паузе и переводится по кадру (30 в секунду): движение ровное, от скорости машины не зависит
  async animate(dir: string, name: string, body: string, seconds: number): Promise<Take> {
    const take: Take = { name, owner: '', dir: join(dir, name), frames: [], captions: [], duration: seconds }
    await mkdir(take.dir, { recursive: true })
    await this.load(body)
    await this.cdp.send('Runtime.evaluate', { expression: `document.body.classList.add('go')` }, this.session)
    for (let i = 0; i < Math.round(seconds * FRAME.fps); i++) {
      const at = i / FRAME.fps
      await this.cdp.send(
        'Runtime.evaluate',
        { expression: `document.getAnimations().forEach((a) => { a.pause(); a.currentTime = ${at * 1000} }); new Promise((done) => requestAnimationFrame(() => done(true)))`, awaitPromise: true },
        this.session,
      )
      const file = `f${String(i + 1).padStart(5, '0')}.jpg`
      await writeFile(join(take.dir, file), await this.shot('jpeg'))
      take.frames.push({ file, at })
    }
    console.log(`  заставка ${name}: ${seconds} с, кадров ${take.frames.length}`)
    return take
  }
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

export const BACKDROP = `background:
  radial-gradient(900px 700px at 85% -5%, rgb(227 179 65 / 0.20), transparent 70%),
  radial-gradient(900px 900px at 0% 105%, rgb(31 91 255 / 0.22), transparent 70%),
  linear-gradient(180deg, ${COLORS.night}, ${COLORS.deep});`

// Монета — знак приложения (public/favicon.svg)
export const COIN = (size: number) => `<svg width="${size}" height="${size}" viewBox="-1 -1 2 2">
  <circle r="0.9" fill="${COLORS.light}"/><circle r="0.8" fill="${COLORS.gold}"/>
  <path d="M0 0 L0 -0.8 A0.8 0.8 0 0 1 0.6472 0.4702 Z" fill="#966c18"/></svg>`

// Фон с рамкой телефона и прозрачным окном под экран; owner — чей телефон (метка над рамкой)
function maskHtml(owner: string): string {
  const { x, y, width, height, radius } = BOX
  const rim = 13
  return `<div style="position:absolute; inset:0; ${BACKDROP}
      -webkit-mask: url('data:image/svg+xml;utf8,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME.width}" height="${FRAME.height}"><path fill-rule="evenodd" d="M0 0H${FRAME.width}V${FRAME.height}H0Z M${x + radius} ${y}h${width - 2 * radius}a${radius} ${radius} 0 0 1 ${radius} ${radius}v${height - 2 * radius}a${radius} ${radius} 0 0 1 -${radius} ${radius}h-${width - 2 * radius}a${radius} ${radius} 0 0 1 -${radius} -${radius}v-${height - 2 * radius}a${radius} ${radius} 0 0 1 ${radius} -${radius}Z"/></svg>`,
      )}');"></div>
    <div style="position:absolute; left:${x - rim}px; top:${y - rim}px; width:${width + 2 * rim}px; height:${height + 2 * rim}px;
      border:${rim}px solid #05070b; border-radius:${radius + rim}px; box-shadow: 0 0 0 2px #2c3446, 0 30px 80px rgb(0 0 0 / 0.55);"></div>
    ${
      owner
        ? `<div style="position:absolute; left:0; right:0; top:${y - rim - 74}px; display:flex; justify-content:center;">
        <div style="display:flex; align-items:center; gap:14px; height:56px; padding:0 26px 0 8px; border-radius:28px; background:rgb(255 255 255 / 0.10); color:#fff; font-size:30px; font-weight:600;">
          <span style="width:42px; height:42px; border-radius:50%; background:${COLORS.gold}; color:${COLORS.ink}; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:24px;">${esc(owner[0])}</span>
          Телефон ${esc(owner)}</div></div>`
        : ''
    }`
}

// Плашка подписи — сверху кадра, над рамкой; «|» в тексте — перенос строки
function captionHtml(text: string): string {
  return `<div style="position:absolute; left:0; right:0; top:44px; height:200px; display:flex; align-items:center; justify-content:center;">
    <div style="max-width:1000px; padding:20px 40px 24px; border-radius:30px; background:${COLORS.gold}; color:${COLORS.ink};
      font-size:62px; line-height:1.12; font-weight:800; letter-spacing:-0.01em; text-align:center; box-shadow: 0 12px 40px rgb(0 0 0 / 0.45);">${esc(text).replace(/\|/g, '<br>')}</div></div>`
}

// ─── ffmpeg ──────────────────────────────────────────────────────────────────

export function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()))
    child.on('error', () => reject(new Error(`Не запустился ${command} — он нужен для монтажа ролика`)))
    child.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error(`${command} — код ${code}:\n${err.slice(-1500)}`))))
  })
}

// Список кадров дубля для ffmpeg: каждый кадр держится до следующего
async function frameList(take: Take): Promise<string> {
  const lines: string[] = []
  take.frames.forEach((f, i) => {
    const next = i + 1 < take.frames.length ? take.frames[i + 1].at : take.duration
    lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, next - f.at).toFixed(4)}`)
  })
  lines.push(`file '${take.frames[take.frames.length - 1].file}'`)
  const file = join(take.dir, 'frames.txt')
  await writeFile(file, lines.join('\n') + '\n')
  return file
}

// Дубль → mp4 во весь кадр: экран в рамке, подписи поверх
async function renderTake(painter: Painter, take: Take, dir: string, painted: Map<string, string>): Promise<string> {
  const paint = async (key: string, html: () => string) => {
    let file = painted.get(key)
    if (!file) {
      file = await painter.paint(html(), join(dir, `art-${painted.size + 1}.png`))
      painted.set(key, file)
    }
    return file
  }
  const out = join(dir, `${take.name}.mp4`)
  const full = take.owner === '' && take.captions.length === 0 // заставка — уже во весь кадр
  const inputs = ['-f', 'concat', '-safe', '0', '-i', await frameList(take)]
  const duration = take.duration.toFixed(3)
  const filters: string[] = []
  let last = 'screen'
  if (full) filters.push(`[0:v]fps=${FRAME.fps},scale=${FRAME.width}:${FRAME.height},format=yuv420p[screen]`)
  else {
    inputs.push('-loop', '1', '-i', await paint('mask:' + take.owner, () => maskHtml(take.owner)))
    filters.push(
      `color=c=black:s=${FRAME.width}x${FRAME.height}:r=${FRAME.fps}:d=${duration}[base]`,
      `[0:v]fps=${FRAME.fps},scale=${BOX.width}:${BOX.height}:flags=lanczos[phone]`,
      `[base][phone]overlay=${BOX.x}:${BOX.y}[placed]`,
      `[placed][1:v]overlay=0:0[screen]`,
    )
    let n = 2
    for (const caption of take.captions) {
      inputs.push('-loop', '1', '-i', await paint('caption:' + caption.text, () => captionHtml(caption.text)))
      const from = caption.from.toFixed(3)
      const to = caption.to.toFixed(3)
      const fade = Math.min(0.18, (caption.to - caption.from) / 3)
      filters.push(
        `[${n}:v]format=rgba,fade=t=in:st=${from}:d=${fade}:alpha=1,fade=t=out:st=${(caption.to - fade).toFixed(3)}:d=${fade}:alpha=1[cap${n}]`,
        `[${last}][cap${n}]overlay=0:0:enable='between(t,${from},${to})'[v${n}]`,
      )
      last = `v${n}`
      n++
    }
  }
  await run('ffmpeg', [
    '-y', '-loglevel', 'error', ...inputs, '-filter_complex', filters.join(';'), '-map', `[${last}]`, '-t', duration,
    '-r', String(FRAME.fps), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', out,
  ])
  return out
}

// Когда дубль начинается в готовом ролике, с: дубли идут встык с наплывом
export function startsOf(takes: Take[]): number[] {
  const starts: number[] = []
  let at = 0
  for (const take of takes) {
    starts.push(at)
    at += take.duration - FADE
  }
  return starts
}

// Все дубли → одна картинка без звука: встык с наплывом, затемнение в начале и в конце. Возвращает длину, с
export async function edit(painter: Painter, takes: Take[], dir: string, out: string): Promise<number> {
  const painted = new Map<string, string>()
  const files: string[] = []
  for (const take of takes) files.push(await renderTake(painter, take, dir, painted))
  const inputs = files.flatMap((f) => ['-i', f])
  const filters: string[] = []
  let last = '0:v'
  let length = takes[0].duration
  for (let i = 1; i < takes.length; i++) {
    filters.push(`[${last}][${i}:v]xfade=transition=fade:duration=${FADE}:offset=${(length - FADE).toFixed(3)}[x${i}]`)
    last = `x${i}`
    length += takes[i].duration - FADE
  }
  filters.push(`[${last}]fade=t=in:st=0:d=0.25,fade=t=out:st=${(length - 0.5).toFixed(3)}:d=0.5,format=yuv420p[video]`)
  await run('ffmpeg', [
    '-y', '-loglevel', 'error', ...inputs, '-filter_complex', filters.join(';'), '-map', '[video]', '-t', length.toFixed(3),
    '-r', String(FRAME.fps), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-an', out,
  ])
  return length
}

export async function fileSize(file: string): Promise<number> {
  return (await readFile(file)).length
}
