// Телефон для съёмки ролика (scripts/promo.ts — вход): своё хранилище и своя страница в Chrome без окна,
// как «устройство» снимков (scripts/shots/common.ts), но действия — как у человека: касание видно
// (кружок под пальцем), текст набирается по букве, экран прокручивается плавно. Запись — кадрами
// (Page.captureScreenshot по кругу) с отметками времени; паузу съёмки ставит сцена (Clip.cut):
// ожидание опроса сервера в ролик не попадает.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sleep, TIMEOUT, type Cdp } from '../shots/common.ts'

// Свой порт сайта: ролик можно снимать, пока идут снимки (у них 4173)
export const PORT = 4174
export const SITE = `http://localhost:${PORT}/Torg_Sin/`
export const PUBLIC_SITE = 'https://goigolden88.github.io/Torg_Sin/' // адрес сайта для зрителя

// Экран телефона: 390 × 844 точки, кадр — вдвое плотнее (780 × 1688 px)
export const SCREEN = { width: 390, height: 844, scale: 2 }

// До скриптов страницы: шрифт как на телефоне (Inter вместо системного шрифта контейнера, если он есть),
// кружок касания и выключенные полосы прокрутки
const ON_NEW_DOCUMENT = `(() => {
  const style = document.createElement('style')
  style.textContent = \`
    html, body, button, input, textarea, select { font-family: Inter, Roboto, system-ui, sans-serif !important; }
    ::-webkit-scrollbar { display: none; }
    input[type='datetime-local']::-webkit-datetime-edit { color: transparent; }
    .promo-touch {
      position: fixed; z-index: 2147483647; pointer-events: none;
      width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%;
      background: rgb(31 91 255 / 0.30); border: 2px solid rgb(31 91 255 / 0.55);
      animation: promo-touch 520ms ease-out forwards;
    }
    @keyframes promo-touch {
      0% { transform: scale(0.5); opacity: 0; }
      25% { transform: scale(1); opacity: 1; }
      55% { transform: scale(0.92); opacity: 1; }
      100% { transform: scale(1.5); opacity: 0; }
    }
  \`
  const add = () => document.head ? document.head.appendChild(style) : setTimeout(add, 0)
  add()
  // Ссылка-приглашение в кадре — с адресом настоящего сайта, а не сайта съёмки (localhost); и кнопка
  // «Поделиться», как на телефоне: у Chrome без окна её нет (окно «Поделиться» в кадр не попадает)
  const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  Object.defineProperty(HTMLInputElement.prototype, 'value', {
    ...value,
    set(v) {
      const link = this.classList.contains('link') && typeof v === 'string'
      value.set.call(this, link ? v.replace(/^https?:[/][/][^#]*/, '${PUBLIC_SITE}').replace(/[?]server=.*$/, '') : v)
    },
  })
  if (!navigator.share) navigator.share = () => Promise.resolve()
  // Поля даты: у Chrome без русской локали (контейнер съёмки) они «12/18/2026, 01:00 PM» — на телефоне
  // друзей будет «18.12.2026, 13:00». Родной текст поля прячется, тот же срок рисуется фоном поля
  setInterval(() => {
    for (const input of document.querySelectorAll('input[type="datetime-local"]')) {
      const m = /^(\\d{4})-(\\d\\d)-(\\d\\d)T(\\d\\d:\\d\\d)/.exec(input.value)
      const text = m ? m[3] + '.' + m[2] + '.' + m[1] + ', ' + m[4] : ''
      if (input.dataset.promoDate === text) continue
      input.dataset.promoDate = text
      const css = getComputedStyle(input)
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="260" height="40"><text x="0" y="20" dominant-baseline="central" font-family="Inter, Roboto, sans-serif" font-size="' +
        parseFloat(css.fontSize) + '" fill="' + css.color + '">' + text + '</text></svg>'
      input.style.backgroundImage = 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")'
      input.style.backgroundRepeat = 'no-repeat'
      input.style.backgroundPosition = css.paddingLeft + ' center'
    }
  }, 150)
  window.__promoTouch = (x, y) => {
    const dot = document.createElement('div')
    dot.className = 'promo-touch'
    dot.style.left = x + 'px'
    dot.style.top = y + 'px'
    document.body.appendChild(dot)
    setTimeout(() => dot.remove(), 600)
  }
})()`

// Что нажать: текст кнопки, ссылки или подписи (точно, затем по началу) либо селектор; within — внутри блока
export type Target = string | { css: string }

function finder(target: Target, within?: string): string {
  const root = within ? `document.querySelector(${JSON.stringify(within)})` : 'document'
  if (typeof target !== 'string') return `(() => { const root = ${root}; return root ? root.querySelector(${JSON.stringify(target.css)}) : null })()`
  return `(() => {
    const root = ${root}
    if (!root) return null
    const text = ${JSON.stringify(target)}
    const shown = [...root.querySelectorAll('button, a, label, summary')].filter((el) => el.offsetParent !== null && !el.disabled)
    const say = (el) => el.innerText.replace(/\\u00a0/g, ' ').trim()
    return shown.find((e) => say(e) === text) || shown.find((e) => say(e).startsWith(text)) || null
  })()`
}

export class Phone {
  private cdp: Cdp
  private session: string
  readonly name: string

  private constructor(cdp: Cdp, session: string, name: string) {
    this.cdp = cdp
    this.session = session
    this.name = name
  }

  static async open(cdp: Cdp, name: string): Promise<Phone> {
    const browserContextId = await cdp.createContext()
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', browserContextId })
    const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true })
    await cdp.send('Page.enable', {}, sessionId)
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] }, sessionId)
    await cdp.send(
      'Emulation.setDeviceMetricsOverride',
      { width: SCREEN.width, height: SCREEN.height, deviceScaleFactor: SCREEN.scale, mobile: true },
      sessionId,
    )
    await cdp.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(SITE).origin, browserContextId })
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: ON_NEW_DOCUMENT }, sessionId)
    return new Phone(cdp, sessionId, name)
  }

  async goto(url: string): Promise<void> {
    await this.cdp.send('Page.navigate', { url }, this.session)
  }

  async eval<T>(expression: string): Promise<T> {
    const r = await this.cdp.send<{ result: { value: T }; exceptionDetails?: { exception?: { description?: string }; text: string } }>(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      this.session,
    )
    if (r.exceptionDetails) throw new Error(`${this.name}: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
    return r.result.value
  }

  private async until(what: string, check: () => Promise<boolean>, timeout = TIMEOUT): Promise<void> {
    const started = Date.now()
    while (Date.now() - started < timeout) {
      if (await check().catch(() => false)) return
      await sleep(120)
    }
    const screen = await this.eval<string>('document.body ? document.body.innerText : ""').catch(() => '')
    throw new Error(`${this.name}: не дождался — ${what}. На экране:\n${screen}`)
  }

  // Ждать текст на экране (within — внутри блока); неразрывные пробелы сумм — как обычные
  async waitText(text: string, within = 'body', timeout = TIMEOUT): Promise<void> {
    const read = `(document.querySelector(${JSON.stringify(within)})?.innerText ?? '').replace(/\\u00a0/g, ' ').includes(${JSON.stringify(text)})`
    await this.until(`«${text}»`, () => this.eval<boolean>(read), timeout)
  }

  async waitGone(text: string): Promise<void> {
    await this.until(`без «${text}»`, () => this.eval<boolean>(`!document.body.innerText.replace(/\\u00a0/g, ' ').includes(${JSON.stringify(text)})`))
  }

  async waitFor(target: Target, within?: string): Promise<void> {
    await this.until(`нет «${typeof target === 'string' ? target : target.css}»`, () => this.eval<boolean>(`!!${finder(target, within)}`))
  }

  // Плавно прокрутить так, чтобы блок оказался в середине экрана (если он не виден целиком)
  async reveal(target: Target, within?: string): Promise<void> {
    await this.waitFor(target, within)
    const moved = await this.eval<boolean>(`(() => {
      const el = ${finder(target, within)}
      const r = el.getBoundingClientRect()
      if (r.top >= 70 && r.bottom <= innerHeight - 90) return false
      const fixed = (() => { for (let p = el; p; p = p.parentElement) { const s = getComputedStyle(p).position; if (s === 'fixed' || s === 'sticky') return true } return false })()
      if (fixed) return false
      scrollBy({ top: r.top + r.height / 2 - innerHeight / 2, behavior: 'smooth' })
      return true
    })()`)
    if (moved) await sleep(520)
  }

  // Плавная прокрутка страницы: на dy точек или к блоку (его верх — на top точек ниже края экрана)
  async scroll(to: number | { css: string; top?: number }, ms = 700): Promise<void> {
    if (typeof to === 'number') await this.eval(`scrollBy({ top: ${to}, behavior: 'smooth' })`)
    else await this.eval(`(() => { const el = document.querySelector(${JSON.stringify(to.css)}); if (el) scrollBy({ top: el.getBoundingClientRect().top - ${to.top ?? 90}, behavior: 'smooth' }) })()`)
    await sleep(ms)
  }

  // Касание: кружок под пальцем, затем нажатие. Кнопка закрыта до ответа сервера — ждать её
  async tap(target: Target, within?: string): Promise<void> {
    await this.reveal(target, within)
    await this.eval(`(() => {
      const el = ${finder(target, within)}
      const r = el.getBoundingClientRect()
      window.__promoTouch(r.left + Math.min(r.width / 2, 160), r.top + r.height / 2)
    })()`)
    await sleep(190)
    await this.eval(`(${finder(target, within)}).click()`)
    await sleep(260)
  }

  // Нажатие без кружка — то, что остаётся за кадром
  async press(target: Target, within?: string): Promise<void> {
    await this.waitFor(target, within)
    await this.eval(`(${finder(target, within)}).click()`)
  }

  private field(label: string): string {
    return `(() => {
      const label = [...document.querySelectorAll('label')].find((l) => l.offsetParent !== null && l.querySelector('span')?.textContent.trim() === ${JSON.stringify(label)})
      return label ? label.querySelector('input, textarea') : null
    })()`
  }

  private async put(label: string, value: string): Promise<void> {
    await this.eval(`(() => {
      const input = ${this.field(label)}
      const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, ${JSON.stringify(value)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  }

  // Ввести в поле с подписью label сразу — за кадром
  async fill(label: string, value: string): Promise<void> {
    await this.until(`поле «${label}»`, () => this.eval<boolean>(`!!${this.field(label)}`))
    await this.put(label, value)
  }

  // Набрать в поле по букве: касание поля, затем текст; pace — мс на букву
  async type(label: string, value: string, pace = 38): Promise<void> {
    await this.until(`поле «${label}»`, () => this.eval<boolean>(`!!${this.field(label)}`))
    const moved = await this.eval<boolean>(`(() => {
      const input = ${this.field(label)}
      const r = input.getBoundingClientRect()
      const off = r.top < 70 || r.bottom > innerHeight - 90
      if (off) scrollBy({ top: r.top + r.height / 2 - innerHeight / 2, behavior: 'smooth' })
      return off
    })()`)
    if (moved) await sleep(520)
    await this.eval(`(() => {
      const input = ${this.field(label)}
      const r = input.getBoundingClientRect()
      window.__promoTouch(r.left + Math.min(r.width / 2, 120), r.top + r.height / 2)
      input.focus({ preventScroll: true })
    })()`)
    await sleep(240)
    await this.put(label, '')
    for (let i = 1; i <= value.length; i++) {
      await this.put(label, value.slice(0, i))
      await sleep(pace)
    }
    await sleep(160)
    await this.eval(`document.activeElement && document.activeElement.blur()`)
  }

  // Кадр экрана: JPEG — для записи, PNG — снимок для портфолио
  async frame(format: 'jpeg' | 'png'): Promise<Buffer> {
    const { data } = await this.cdp.send<{ data: string }>(
      'Page.captureScreenshot',
      format === 'jpeg' ? { format, quality: 93, optimizeForSpeed: true } : { format },
      this.session,
    )
    return Buffer.from(data, 'base64')
  }

  async still(file: string): Promise<void> {
    await sleep(300)
    await writeFile(file, await this.frame('png'))
    console.log('  кадр', file)
  }
}

// ─── Дубль: запись одного телефона с подписями ───────────────────────────────

export type Caption = { text: string; from: number; to: number }
export type Take = {
  name: string
  owner: string // чей телефон — метка над экраном
  dir: string
  frames: { file: string; at: number }[] // at — секунды от начала дубля (без вырезанного)
  captions: Caption[]
  duration: number
}

const PACE = 1.22

export class Clip {
  private phone: Phone
  private take: Take
  private started = 0 // начало текущего куска записи
  private before = 0 // записано до него, мс
  private running = false
  private loop: Promise<void> | null = null
  private line: { text: string; from: number } | null = null

  private constructor(phone: Phone, take: Take) {
    this.phone = phone
    this.take = take
  }

  // Снять дубль: всё, что делает act, пишется кадрами. Возвращает дубль для монтажа
  static async shoot(dir: string, name: string, phone: Phone, owner: string, act: (clip: Clip) => Promise<void>): Promise<Take> {
    const take: Take = { name, owner, dir: join(dir, name), frames: [], captions: [], duration: 0 }
    await mkdir(take.dir, { recursive: true })
    const clip = new Clip(phone, take)
    clip.resume()
    try {
      await act(clip)
    } finally {
      await clip.pause()
    }
    clip.say(null)
    // Дубль чуть ускоряется: человек нажимает медленнее, чем зрителю хочется смотреть
    for (const frame of take.frames) frame.at /= PACE
    for (const caption of take.captions) {
      caption.from /= PACE
      caption.to /= PACE
    }
    take.duration = clip.before / 1000 / PACE
    console.log(`  дубль ${name}: ${take.duration.toFixed(1)} с, кадров ${take.frames.length}`)
    return take
  }

  private now(): number {
    return this.before + (this.running ? Date.now() - this.started : 0)
  }

  private resume(): void {
    this.started = Date.now()
    this.running = true
    this.loop = (async () => {
      while (this.running) {
        const at = this.now()
        const data = await this.phone.frame('jpeg')
        if (!this.running && this.take.frames.length) break
        const file = `f${String(this.take.frames.length + 1).padStart(5, '0')}.jpg`
        await writeFile(join(this.take.dir, file), data)
        this.take.frames.push({ file, at: at / 1000 })
      }
    })()
  }

  private async pause(): Promise<void> {
    if (!this.running) return
    this.before = this.now()
    this.running = false
    await this.loop
  }

  // Подпись на плашке — с этого момента и до следующей (null — убрать)
  say(text: string | null): void {
    const at = this.now() / 1000
    if (this.line && at - this.line.from > 0.05) this.take.captions.push({ text: this.line.text, from: this.line.from, to: at })
    this.line = text ? { text, from: at } : null
  }

  // Подержать кадр
  hold(ms: number): Promise<void> {
    return sleep(ms)
  }

  // За кадром: запись стоит, пока идёт off (ожидание сервера, действия других участников)
  async cut(off: () => Promise<void>): Promise<void> {
    await this.pause()
    try {
      await off()
    } finally {
      this.resume()
    }
  }
}
