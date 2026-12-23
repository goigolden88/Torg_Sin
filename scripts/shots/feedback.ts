// «Сообщить об ошибке или идее» (#203): «Настройки» → строка → форма отзыва; ответ 503 — «попробуйте позже»,
// текст на месте; ответ 201 и двойное касание — один отзыв, поля пусты; «Справка» → ссылка внизу → форма,
// откуда — help/<раздел>; черновик (#219) — на месте после «Назад» и обновления страницы. Сеть к Воркеру не нужна: до загрузки страницы fetch на адрес Воркера подменён —
// отвечает кодом из window.__feedback.status, считает вызовы и хранит последнее тело. Замер — как у
// «Настроек» (settings.ts, measure): на телефоне и на 320 и 360 px
import { Device, SITE, sleep, type Cdp, type Size } from './common.ts'
import { LATEST, measure } from './settings.ts'
import { FEEDBACK_URL, LATER, SENT } from '../../src/screens/feedbackParts.ts'

const PARTS = '.seg-button, .more-toggle, .page-back, .field > span, .feedback-note, .feedback-restored, .feedback-result, .feedback-meta dt, .feedback-meta dd, .feedback .button'
const ROWS = '.feedback-kinds, .feedback-actions'

// Подмена fetch до любых скриптов страницы: Воркер отвечает кодом status с телом по контракту
const FAKE_WORKER = `(() => {
  const state = { status: 201, delay: 1000, calls: 0, last: null }
  window.__feedback = state
  const real = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input.url
    if (url !== ${JSON.stringify(FEEDBACK_URL)}) return real(input, init)
    state.calls += 1
    state.last = init && init.body ? JSON.parse(init.body) : null
    const answers = { 201: { ok: true }, 400: { error: 'Слишком короткий текст' }, 503: { error: 'Отзывы пока не настроены' } }
    const body = JSON.stringify(answers[state.status] ?? {})
    return new Promise((resolve) => setTimeout(() => resolve(new Response(body, { status: state.status, headers: { 'Content-Type': 'application/json' } })), state.delay))
  }
})()`

type Fake = { status: number; delay: number; calls: number; last: Record<string, unknown> | null }

type Form = { kinds: string[]; pressed: string[]; count: string; note: boolean; folded: boolean; send: boolean; back: string; backHref: string | null; text: string; title: string; place: string }

const FORM = `(() => {
  const shown = (el) => el && el.offsetParent !== null
  const back = document.querySelector('.page-back')
  const title = [...document.querySelectorAll('.topbar-title, .page-title')].find(shown)
  return {
    kinds: [...document.querySelectorAll('.feedback-kinds .seg-button')].map((b) => b.innerText.trim()),
    pressed: [...document.querySelectorAll('.feedback-kinds .seg-button[aria-pressed="true"]')].map((b) => b.innerText.trim()),
    count: document.querySelector('.feedback-count')?.innerText.trim() ?? '',
    note: document.body.innerText.includes('Отзыв увидит только разработчик. Не пишите паролей и личного.'),
    folded: document.querySelector('.feedback .more-toggle')?.getAttribute('aria-expanded') === 'false' && !document.querySelector('.feedback-meta'),
    send: !document.querySelector('.feedback button[type="submit"]').disabled,
    back: back?.innerText.trim() ?? '',
    backHref: back?.getAttribute('href') ?? null,
    text: document.querySelector('.feedback textarea').value,
    title: title?.innerText.trim() ?? '',
    place: [...document.querySelectorAll('.nav-item[aria-current="page"]')].map((a) => a.innerText.trim()).join(),
  }
})()`

// «Что приложится» раскрыто: подпись → значение
const META = `Object.fromEntries([...document.querySelectorAll('.feedback-meta-row')].map((r) => [r.querySelector('dt').innerText.trim(), r.querySelector('dd').innerText.trim()]))`

async function fake(device: Device): Promise<Fake> {
  return device.eval<Fake>('window.__feedback')
}

// Ждать, пока подмена ответит и форма покажет итог
async function result(device: Device, text: string): Promise<void> {
  await device.waitIn('.feedback-result', text)
}

export async function feedback(cdp: Cdp, size: Size) {
  console.log(`Отзыв, ${size.width} px`)
  const device = await Device.open(cdp, size, 'отзыв')
  await device.onNewDocument(FAKE_WORKER)

  // 1. «Настройки» → «О приложении» → строка → форма: три вида, «Пожелание», счётчик, заметка, «Что приложится» свёрнуто
  await device.goto(SITE + '#/settings')
  await device.waitText('О приложении')
  await device.press('Сообщить об ошибке или идее')
  await device.waitText('Что приложится')
  if ((await device.eval<string>('location.hash')) !== '#/feedback') throw new Error('Строка «Настроек» ведёт не на #/feedback')
  const form = await device.eval<Form>(FORM)
  const bad: string[] = []
  if (form.kinds.join() !== 'Ошибка,Пожелание,Идея') bad.push(`виды: ${form.kinds.join(', ')}`)
  if (form.pressed.join() !== 'Пожелание') bad.push(`выбран: ${form.pressed.join(', ')}`)
  if (form.count !== '0 / 2000') bad.push(`счётчик «${form.count}»`)
  if (!form.note) bad.push('нет заметки «Отзыв увидит только разработчик…»')
  if (!form.folded) bad.push('«Что приложится» не свёрнуто')
  if (form.send) bad.push('«Отправить» открыта при пустом тексте')
  if (form.back !== '← Настройки' || form.backHref !== '#/settings') bad.push(`назад: «${form.back}» → ${form.backHref}`)
  const title = size.width < 1024 ? 'Отзыв' : 'Сообщить об ошибке или идее'
  if (form.title !== title) bad.push(`заголовок «${form.title}», ждали «${title}»`)
  if (!form.place.includes('Настройки')) bad.push(`в меню выделено «${form.place}»`)
  if (bad.length) throw new Error(`Форма отзыва: ${bad.join('; ')}`)
  await measure(device, 'Форма отзыва', PARTS, size)

  await device.press('Что приложится')
  await device.waitIn('.feedback-meta', 'settings')
  const meta = await device.eval<Record<string, string>>(META)
  const want: Record<string, string> = { Версия: LATEST.version, Экран: 'settings', 'Ширина окна': String(size.width), Тема: device.theme }
  for (const [label, value] of Object.entries(want)) if (meta[label] !== value) bad.push(`${label}: «${meta[label]}», ждали «${value}»`)
  if (!/^\d{2}\.\d{2} \d{2}:\d{2} · ([0-9a-f]{7}|локальная)$/.test(meta['Сборка'] ?? '')) bad.push(`Сборка: «${meta['Сборка']}»`)
  if (!meta['Браузер']) bad.push('нет строки браузера')
  if ('Ошибка' in meta) bad.push('ошибка экрана — без сбоя')
  if (bad.length) throw new Error(`«Что приложится»: ${bad.join('; ')}`)
  if ((await fake(device)).calls !== 0) throw new Error('Отзыв ушёл без нажатия «Отправить»')
  await measure(device, 'Форма отзыва, «Что приложится» раскрыто', PARTS, size)
  await device.shot('F1-otzyv')

  // 2. Текст набран, Воркер отвечает 503 — «попробуйте позже», текст на месте
  const text = 'Хочу видеть в «Сводке», кто ещё не поставил'
  await device.fill('Что случилось или чего хочется', text)
  await device.waitIn('.feedback-count', `${text.length} / 2000`)
  await device.eval('window.__feedback.status = 503')
  await device.press('Отправить')
  await result(device, LATER)
  if ((await device.value('.feedback textarea')) !== text) throw new Error('После отказа Воркера текст отзыва стёрт')
  if ((await fake(device)).calls !== 1) throw new Error(`Вызовов Воркера после отказа: ${(await fake(device)).calls}, ждали 1`)
  await measure(device, 'Форма отзыва, отказ', PARTS, size)
  await device.shot('F2-otzyv-ne-poluchilos')

  // 3. «Идея», подпись, Воркер отвечает 201; двойное касание «Отправить» — один отзыв, поля пусты, вид остаётся
  await device.press('Идея')
  await device.fill('Как вас подписать (по желанию)', 'Гена')
  await device.eval('window.__feedback.status = 201')
  await device.eval(`(() => {
    const b = document.querySelector('.feedback button[type="submit"]')
    b.click()
    b.click()
  })()`)
  await result(device, SENT)
  const sent = await fake(device)
  if (sent.calls !== 2) throw new Error(`Двойное касание: вызовов Воркера ${sent.calls - 1}, ждали один`)
  const body = sent.last ?? {}
  const meta2 = (body.meta ?? {}) as Record<string, unknown>
  if (body.app !== 'torgsin' || body.kind !== 'idea' || body.trap !== '' || body.text !== text || body.name !== 'Гена' || meta2.screen !== 'settings') {
    throw new Error(`Тело отзыва: ${JSON.stringify(body)}`)
  }
  const after = await device.eval<Form>(FORM)
  if (after.text !== '' || after.count !== '0 / 2000') throw new Error(`После отправки текст не стёрт: «${after.text}»`)
  if ((await device.value('.feedback input.input')) !== '') throw new Error('После отправки подпись не стёрта')
  if (after.pressed.join() !== 'Идея') throw new Error(`После отправки выбран вид «${after.pressed.join()}», ждали «Идея»`)
  await measure(device, 'Форма отзыва, отправлено', PARTS, size)
  await device.shot('F3-otzyv-otpravleno')

  // 4. «Справка» → раздел «Пари» → ссылка внизу → форма; «← Назад» — в раздел, откуда — help/offer
  await device.goto(SITE + '#/help/offer')
  await device.waitText('Нашли ошибку или есть идея — напишите, отзыв увидит только разработчик.')
  await measure(device, '«Справка» со ссылкой на отзыв', '.help-feedback .set-row, .help-feedback .set-label, .help-feedback p', size)
  await device.press('Сообщить об ошибке или идее')
  await device.waitText('Что приложится')
  if ((await device.eval<string>('location.hash')) !== '#/feedback/help/offer') throw new Error('Ссылка «Справки» ведёт не на #/feedback/help/offer')
  const fromHelp = await device.eval<Form>(FORM)
  if (fromHelp.back !== '← Назад' || fromHelp.backHref !== '#/help/offer') throw new Error(`Назад из формы: «${fromHelp.back}» → ${fromHelp.backHref}`)
  if (fromHelp.pressed.join() !== 'Пожелание') throw new Error(`Из «Справки» выбран вид «${fromHelp.pressed.join()}»`)
  await device.fill('Что случилось или чего хочется', 'Непонятно про встречное пари')
  await device.press('Отправить')
  await result(device, SENT)
  const help = await fake(device)
  const helpMeta = ((help.last ?? {}).meta ?? {}) as Record<string, unknown>
  if (helpMeta.screen !== 'help/offer' || help.last?.kind !== 'wish') throw new Error(`Отзыв из «Справки»: ${JSON.stringify(help.last)}`)
  await measure(device, 'Форма отзыва из «Справки»', PARTS, size)
  await device.shot('F4-otzyv-iz-spravki')

  await draft(device, size)
  await noStorage(cdp, size)
}

// 5. Черновик (#219): вид, текст и подпись — на месте после «Назад» и после обновления страницы, один на
// «Настройки» и «Справку»; отправили — пусто, даже если форму закрыли или открыли снова, пока шла отправка
async function draft(device: Device, size: Size): Promise<void> {
  const text = 'Не нашёл, как позвать друга в комнату'
  await open(device, '#/feedback')
  await expectDraft(device, 'После отправленного', { text: '', name: '', kind: 'Пожелание' })
  await device.press('Ошибка')
  await device.fill(TEXT, text)
  await device.fill(NAME, 'Вера')
  if (await device.eval<boolean>(RESTORED)) throw new Error('«Текст сохранён с прошлого раза» — у только что набранного')

  await device.press('← Настройки')
  await device.waitText('О приложении')
  await device.press('Сообщить об ошибке или идее')
  await expectDraft(device, 'После «Назад»', { text, name: 'Вера', kind: 'Ошибка' })
  const stored = await device.eval<string>(`localStorage.getItem('${DRAFT_KEY}')`)
  if (stored !== JSON.stringify({ kind: 'bug', text, name: 'Вера' })) throw new Error(`В черновике лишнее: ${stored}`)
  await open(device, '#/feedback/help/offer')
  await expectDraft(device, 'Из «Справки»', { text, name: 'Вера', kind: 'Ошибка' })
  await device.goto(SITE + '#/feedback')
  await device.waitIn('.page-back', '← Настройки') // адрес сменился — иначе обновится форма из «Справки»
  await device.reload()
  await expectDraft(device, 'После обновления страницы', { text, name: 'Вера', kind: 'Ошибка' })
  await measure(device, 'Форма отзыва, восстановлено', PARTS, size)
  await device.shot('F5-otzyv-vosstanovlen')

  // Отправили и сразу закрыли — черновик стёрт; страница обновлена, счёт вызовов подмены — с нуля
  await device.press('Отправить')
  await device.waitIn('.feedback-actions', 'Отправляю…')
  await device.press('← Настройки')
  await device.waitText('О приложении')
  await expectCalls(device, 1)
  await sleep(1500) // ответ подмены — через секунду
  await device.press('Сообщить об ошибке или идее')
  await expectDraft(device, 'Отправлено при закрытой форме', { text: '', name: '', kind: 'Пожелание' })

  // Закрыли и открыли, пока идёт: второй раз тот же текст не отправить, после ответа — пусто
  await device.eval('window.__feedback.delay = 2000')
  await device.fill(TEXT, text)
  await device.press('Отправить')
  await device.waitIn('.feedback-actions', 'Отправляю…')
  await device.press('← Настройки')
  await device.press('Сообщить об ошибке или идее')
  await device.waitIn('.feedback-actions', 'Отправляю…')
  await result(device, SENT)
  await expectDraft(device, 'Открыли снова, пока отправлялось', { text: '', name: '', kind: 'Пожелание' })
  await expectCalls(device, 2)

  // Пока шла отправка, набрали новое — оно остаётся, и в форме, и черновиком
  await device.fill(TEXT, text)
  await device.press('Отправить')
  await device.waitIn('.feedback-actions', 'Отправляю…')
  await device.fill(TEXT, 'Новый текст')
  await result(device, SENT)
  await expectCalls(device, 3)
  await device.reload()
  await expectDraft(device, 'Новое за время отправки', { text: 'Новый текст', name: '', kind: 'Пожелание' })

  // Стёрли в поле — черновика нет; мусор в памяти — форма пустая
  await device.fill(TEXT, '   ')
  if ((await device.eval<string | null>(`localStorage.getItem('${DRAFT_KEY}')`)) !== null) throw new Error('Текст стёрт, а черновик остался')
  await device.eval(`localStorage.setItem('${DRAFT_KEY}', '{мусор')`)
  await device.reload()
  await expectDraft(device, 'Мусор в памяти', { text: '', name: '', kind: 'Пожелание' })
}

// 6. Память браузера недоступна — форма работает, как без черновика: набрали, отправили, поля пусты
async function noStorage(cdp: Cdp, size: Size): Promise<void> {
  const device = await Device.open(cdp, size, 'отзыв без памяти')
  await device.onNewDocument(FAKE_WORKER)
  await device.onNewDocument(`Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('нет доступа', 'SecurityError') } })`)
  await open(device, '#/feedback')
  await device.fill(TEXT, 'Без памяти браузера')
  await device.fill(NAME, 'Дима')
  await device.press('Отправить')
  await result(device, SENT)
  await expectDraft(device, 'Память недоступна', { text: '', name: '', kind: 'Пожелание' })
}

const TEXT = 'Что случилось или чего хочется'
const NAME = 'Как вас подписать (по желанию)'
const DRAFT_KEY = 'torgsin.feedbackDraft'
const RESTORED = `document.querySelector('.feedback-restored')?.innerText.trim() === 'Текст сохранён с прошлого раза'`

async function open(device: Device, hash: string): Promise<void> {
  await device.goto(SITE + hash)
  await device.waitText('Что приложится')
}

// Форма открыта: текст, подпись и вид — как ждали; строка о сохранённом — только у непустого. Ждать, пока
// сойдётся: после перехода и обновления форма рисуется не сразу
async function expectDraft(device: Device, where: string, want: { text: string; name: string; kind: string }): Promise<void> {
  const read = `(() => {
    const f = document.querySelector('.feedback')
    return f && JSON.stringify({
      text: f.querySelector('textarea').value,
      name: f.querySelector('input.input').value,
      kind: f.querySelector('.seg-button[aria-pressed="true"]')?.innerText.trim(),
      restored: ${RESTORED},
    })
  })()`
  const wanted = JSON.stringify({ ...want, restored: want.text !== '' })
  const started = Date.now()
  let seen: string | null = null
  while (Date.now() - started < 5000) {
    seen = await device.eval<string | null>(read).catch(() => null)
    if (seen === wanted) return
    await sleep(100)
  }
  throw new Error(`${where}: в форме ${seen}, ждали ${wanted}`)
}

async function expectCalls(device: Device, n: number): Promise<void> {
  const { calls } = await fake(device)
  if (calls !== n) throw new Error(`Вызовов Воркера ${calls}, ждали ${n}`)
}
