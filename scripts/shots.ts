// Снимки экранов для отчёта PR (Р-10: каждый экран — на 390 и 1280 px; меню — выехавшее на 390 px,
// развёрнутое и свёрнутое на 1280 и 1920 px; событие — на 1024, 1280, 1440, 1536, 1920 и
// 2560 px с проверкой, что оно во всю ширину области, по центру и от 1280 px в две колонки).
// Собирает сайт, поднимает vite preview (порт 4173) и запасной сервер комнат (server/node) в памяти
// с выдуманным паролем, затем ведёт Chrome без окна по сценариям из scripts/shots/: у каждого
// «устройства» своё хранилище (отдельный контекст браузера). Chrome управляется по
// DevTools-протоколу — обычный --screenshot не умеет нажимать кнопки. PNG — в shots/ (не в репо).
// Сбой — код выхода 1.
//
// Сценарии идут в несколько потоков (THREADS, #149): у каждого потока свой Chrome со своим профилем
// и свой общий сервер снимков на своём порту; сайт (vite preview) — один на всех. Поток берёт
// следующий сценарий (на одной ширине) из общей очереди; вывод сценария печатается целиком, когда
// он закончился. Упавший сценарий не останавливает другие: их снимки снимаются, сбои — в конце.
// В конце — время каждой части, медленные — сверху.
//
// Тема — параметр прогона (Р-50, #166): каждый сценарий — в светлой и в тёмной теме системы,
// снимок — shots/<ширина>-<тема>-<имя>.png (common.ts, withTheme).
//
// npm run shots — все сценарии в обеих темах, shots/ сначала очищается.
// npm run shots -- outcomes courts — только названные (ширины и темы — как во всём прогоне),
// shots/ не очищается: снимки других сценариев остаются. Имена — в списке SCENARIOS в конце файла.
// npm run shots -- --theme=dark [имена] — только одна тема (light или dark); shots/ не очищается.
// npm run shots -- --part=1/2, затем --part=2/2 — полный прогон частями (17.12): целиком он идёт дольше
// 10 минут — предела одной команды у исполнителя. Сценарии делятся через один (1-й, 3-й… и 2-й, 4-й…),
// чтобы части шли примерно поровну; shots/ очищает только первая часть полного прогона.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ChildProcess } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { format } from 'node:util'
import { build, preview, runnerImport } from 'vite'
import {
  Cdp,
  launchChrome,
  OUT,
  PASSWORD,
  PORT,
  SIZES,
  THEMES,
  WIDE,
  withTheme,
  type RoomsServer,
  type ServerModule,
  type Size,
  type Theme,
} from './shots/common.ts'
import { auction } from './shots/auction.ts'
import { backup } from './shots/backup.ts'
import { choices } from './shots/choices.ts'
import { close } from './shots/close.ts'
import { courts } from './shots/courts.ts'
import { crash } from './shots/crash.ts'
import { drafts } from './shots/drafts.ts'
import { eventWidth } from './shots/event-width.ts'
import { feed } from './shots/feed.ts'
import { feedback } from './shots/feedback.ts'
import { help } from './shots/help.ts'
import { history } from './shots/history.ts'
import { historyMany } from './shots/history-many.ts'
import { host } from './shots/host.ts'
import { joins } from './shots/joins.ts'
import { known } from './shots/known.ts'
import { layout } from './shots/layout.ts'
import { longName } from './shots/long-name.ts'
import { lots } from './shots/lots.ts'
import { members } from './shots/members.ts'
import { news } from './shots/news.ts'
import { noGuarantor } from './shots/no-guarantor.ts'
import { offerOutcomes } from './shots/offer-outcomes.ts'
import { offers } from './shots/offers.ts'
import { outcomes } from './shots/outcomes.ts'
import { pace } from './shots/pace.ts'
import { pasteLink } from './shots/paste-link.ts'
import { points } from './shots/points.ts'
import { promises } from './shots/promises.ts'
import { settings } from './shots/settings.ts'
import { settle } from './shots/settle.ts'
import { scenario } from './shots/start.ts'
import { subjects } from './shots/subjects.ts'
import { summary } from './shots/summary.ts'
import { theme } from './shots/theme.ts'

// Что нужно сценарию: Chrome, общий сервер снимков (его берут start и layout) и запуск своего
type Context = { cdp: Cdp; server: RoomsServer; startServer: ServerModule['startServer'] }
// perSize — сценарий на каждой ширине SIZES (все такие — по ширине за раз, как прежде);
// иначе — один раз, ширины выбирает сам сценарий
type Scenario = { name: string; about: string } & (
  | { perSize: (ctx: Context, size: Size) => Promise<void> }
  | { once: (ctx: Context) => Promise<void> }
)

// Имена из командной строки; неизвестное — ошибка со списком, до сборки
function choose(names: string[]): Scenario[] {
  const unknown = names.filter((name) => !SCENARIOS.some((s) => s.name === name))
  if (unknown.length) {
    const list = SCENARIOS.map((s) => `  ${s.name} — ${s.about}`).join('\n')
    throw new Error(`Нет такого сценария: ${unknown.join(', ')}. Есть:\n${list}`)
  }
  return names.length ? SCENARIOS.filter((s) => names.includes(s.name)) : SCENARIOS
}

// Темы прогона: --theme=light | --theme=dark — одна; нет флага — обе. Чужое значение — ошибка до сборки
function chooseThemes(flags: string[]): Theme[] {
  if (!flags.length) return THEMES
  const picked = flags.map((f) => f.slice('--theme='.length))
  const unknown = picked.filter((t) => !THEMES.includes(t as Theme))
  if (unknown.length) throw new Error(`Нет такой темы: ${unknown.join(', ')}. Есть: ${THEMES.join(', ')}`)
  return THEMES.filter((t) => picked.includes(t))
}

// Часть прогона: --part=k/n — сценарии с номерами k, k+n, k+2n… (с единицы). Нет флага — все
function choosePart(flags: string[], all: Scenario[]): { part: number; of: number; chosen: Scenario[] } {
  if (!flags.length) return { part: 1, of: 1, chosen: all }
  const m = /^--part=(\d+)\/(\d+)$/.exec(flags[flags.length - 1])
  const part = m ? Number(m[1]) : 0
  const of = m ? Number(m[2]) : 0
  if (!m || of < 1 || part < 1 || part > of) throw new Error(`Часть прогона — --part=k/n, 1 ≤ k ≤ n (например --part=1/2), а не ${flags[flags.length - 1]}`)
  return { part, of, chosen: all.filter((_, i) => i % of === part - 1) }
}

// Потоков — три, но не больше ядер: иначе Chrome'ы мешают друг другу и экраны не успевают за TIMEOUT
const THREADS = Math.max(1, Math.min(3, availableParallelism()))

// Шаг очереди: сценарий на одной ширине (perSize) или целиком (once)
type Job = { name: string; label: string; run: (ctx: Context) => Promise<void> }
type Done = { job: Job; seconds: number; error: string | null }

// Вывод шага — в его буфер и целиком по окончании: потоки идут вперемешку, читать — по сценарию
const output = new AsyncLocalStorage<string[]>()
const print = console.log
console.log = (...args: unknown[]) => {
  const lines = output.getStore()
  if (lines) lines.push(format(...args))
  else print(...args)
}

// Шаг — в своей теме: устройства сценария открываются в ней (withTheme, common.ts)
function jobs(chosen: Scenario[], themes: Theme[]): Job[] {
  const list: Job[] = []
  for (const theme of themes) {
    for (const size of SIZES)
      for (const s of chosen)
        if ('perSize' in s) list.push({ name: s.name, label: `${s.name}, ${size.name} px, ${theme}`, run: (c) => withTheme(theme, () => s.perSize(c, size)) })
    for (const s of chosen) if ('once' in s) list.push({ name: s.name, label: `${s.name}, ${theme}`, run: (c) => withTheme(theme, () => s.once(c)) })
  }
  return list
}

async function runJob(ctx: Context, job: Job): Promise<Done> {
  const lines: string[] = []
  const started = Date.now()
  let error: string | null = null
  try {
    await output.run(lines, () => job.run(ctx))
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  await ctx.cdp.closeContexts()
  const seconds = Math.round((Date.now() - started) / 1000)
  for (const line of lines) print(line)
  print(error ? `  СБОЙ: ${job.label} — ${error}` : `  ${job.label} — ${seconds} с`)
  return { job, seconds, error }
}

// Поток: свой Chrome (свой профиль) и свой общий сервер снимков; берёт шаги из общей очереди
async function thread(queue: Job[], startServer: ServerModule['startServer'], done: Done[]): Promise<void> {
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0 })
  const profile = await mkdtemp(join(tmpdir(), 'torgsin-shots-'))
  let chrome: ChildProcess | null = null
  let cdp: Cdp | null = null
  try {
    const launched = await launchChrome(profile)
    chrome = launched.process
    cdp = await Cdp.connect(launched.url)
    const ctx: Context = { cdp, server, startServer }
    for (let job = queue.shift(); job; job = queue.shift()) done.push(await runJob(ctx, job))
  } finally {
    if (cdp) {
      await cdp.send('Browser.close').catch(() => undefined)
      cdp.close()
    }
    chrome?.kill('SIGKILL')
    await server.close()
    await rm(profile, { recursive: true, force: true }).catch(() => undefined)
  }
}

// Время частей: сумма по ширинам, медленные — сверху
function timings(done: Done[]): void {
  const parts = new Map<string, Done[]>()
  for (const d of done) parts.set(d.job.name, [...(parts.get(d.job.name) ?? []), d])
  const rows = [...parts].map(([name, list]) => ({ name, list, total: list.reduce((sum, d) => sum + d.seconds, 0) }))
  rows.sort((a, b) => b.total - a.total)
  print('Время частей:')
  for (const { name, list, total } of rows) {
    const sizes = list.length > 1 ? ` (${list.map((d) => `${d.job.label.slice(name.length + 2)}: ${d.seconds} с`).join(', ')})` : ''
    print(`  ${name} — ${total} с${sizes}`)
  }
}

async function main(): Promise<void> {
  const started = Date.now()
  const args = process.argv.slice(2)
  const flags = args.filter((a) => a.startsWith('--theme='))
  const partFlags = args.filter((a) => a.startsWith('--part='))
  const names = args.filter((a) => !a.startsWith('--theme=') && !a.startsWith('--part='))
  const { part, of, chosen } = choosePart(partFlags, choose(names))
  const themes = chooseThemes(flags)
  if (!names.length && !flags.length && part === 1) await rm(OUT, { recursive: true, force: true })
  if (of > 1) console.log(`Часть ${part} из ${of}`)
  await mkdir(OUT, { recursive: true })
  console.log('Сценарии:', chosen.map((s) => s.name).join(', '))
  console.log('Темы:', themes.join(', '))
  console.log('Сборка сайта…')
  await build({ logLevel: 'warn' })

  // Запасной сервер (server/node): тот же код, что у Worker'а; комнаты — в памяти
  const { module } = await runnerImport<ServerModule>('./server/node/app.ts', { configFile: false, logLevel: 'warn' })
  const site = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' })
  const queue = jobs(chosen, themes)
  const threads = Math.min(THREADS, queue.length)
  const done: Done[] = []
  console.log(`Потоков: ${threads}, шагов: ${queue.length}`)
  try {
    const results = await Promise.allSettled(Array.from({ length: threads }, () => thread(queue, module.startServer, done)))
    const broken = results.find((r) => r.status === 'rejected')
    if (broken) throw broken.reason
  } finally {
    await site.close()
  }
  timings(done)
  const total = Math.round((Date.now() - started) / 1000)
  print(`Всего: ${Math.floor(total / 60)} мин ${total % 60} с`)
  const failed = done.filter((d) => d.error)
  if (failed.length) throw new Error(`Сбои (${failed.length}):\n` + failed.map((d) => `  ${d.job.label} — ${d.error}`).join('\n'))
  console.log('Готово: снимки в', OUT)
}

// Сценарии в порядке прогона: имя (для npm run shots -- <имя>) и что снимает. Код — в scripts/shots/<имя>.ts
const SCENARIOS: Scenario[] = [
  {
    name: 'start',
    about: 'вход: комната, приглашение, заявки, события и ставки, ссылка для другого устройства, нет связи (01–20, 12a–12n)',
    perSize: (c, size) => scenario(c.cdp, size, c.server, c.startServer),
  },
  {
    name: 'feed',
    about: 'лента комнаты: все споры, «ждут вас» сверху, числа с основанием, фильтры, «+ Спор», «Участники», «Нет» с карточки, лента рядом со спором (F1–F6)',
    perSize: (c, size) => feed(c.cdp, size, c.startServer),
  },
  { name: 'outcomes', about: 'исход события: предложение, возражение, решение, голосование, согласие, окончательно, «Повторить» (24–32b, 38–41)', perSize: (c, size) => outcomes(c.cdp, size, c.startServer) },
  { name: 'offers', about: 'пари: новое, принять, встречное, отозвать, список (43–54)', perSize: (c, size) => offers(c.cdp, size, c.startServer) },
  {
    name: 'drafts',
    about: 'черновик «Нового спора»: после перезагрузки и ухода, у каждой комнаты и вида свой, негодное названо, «Очистить», ответ потерялся — спор один (D1–D3)',
    perSize: (c, size) => drafts(c.cdp, size, c.startServer),
  },
  { name: 'offer-outcomes', about: 'исход пари: отметки сторон, гарант, новый гарант, окончательно (55–63)', perSize: (c, size) => offerOutcomes(c.cdp, size, c.startServer) },
  { name: 'courts', about: 'апелляция и суд по событию и по пари, одна «Позвать в чат»; истёкшее пари (80–93)', perSize: (c, size) => courts(c.cdp, size, c.startServer) },
  { name: 'paste-link', about: '«Вставить ссылку» и заметка про экран «Домой» на iPhone (64–68)', perSize: (c, size) => pasteLink(c.cdp, size, c.startServer) },
  {
    name: 'joins',
    about: 'заявки в «Моих комнатах»: ждёт, отклонена, рядом с комнатой, впустили при закрытом приложении, «Убрать», нет связи (J1–J3)',
    perSize: (c, size) => joins(c.cdp, size, c.startServer),
  },
  { name: 'subjects', about: 'предмет спора: событие и пари о ком-то, пометки (91–98)', perSize: (c, size) => subjects(c.cdp, size, c.startServer) },
  { name: 'known', about: '«Исход уже известен»: досрочно в событии и в пари (99–106)', perSize: (c, size) => known(c.cdp, size, c.startServer) },
  {
    name: 'settle',
    about: '«Расчёт»: пусто, блок в комнате, по ставкам и меньше переводов, «Перевёл» и «Получил» с лишним нулём, смена режима, создание, таблица очков, карточки (110–118)',
    perSize: (c, size) => settle(c.cdp, size, c.startServer),
  },
  {
    name: 'history',
    about: '«История»: пусто, число у вкладки «История» и прошедшее внизу ленты, сезоны «Квартал · Год · Всё время» с итогами и графиком, «Победители кварталов и лет», «Позвать в чат» с местами, прошедшее, «С моим участием», «Назад» из пари; карточка участника (120–123f)',
    perSize: (c, size) => history(c.cdp, size, c.startServer),
  },
  {
    name: 'history-many',
    about: '«График итогов» в комнате из восьми: семь подписей и серая линия, длинное имя, почти равные итоги, подсказка; на телефоне — и на 320 px (122b); список участников «Расчёта» (122c); короткие имена с длинным основанием (122k, 122l)',
    perSize: (c, size) => historyMany(c.cdp, size, c.startServer),
  },
  {
    name: 'long-name',
    about: 'имена в 30 знаков без пробелов: «Кто кому» в обе стороны, лента, кнопки выбора в формах, новый гарант, «Для кого»; короткие — как раньше; на телефоне — и на 320 и 360 px (230–238)',
    perSize: (c, size) => longName(c.cdp, size, c.startServer),
  },
  { name: 'backup', about: '«Скачать копию комнаты»: кнопка, файл, сервер не отдал копию (124–126)', perSize: (c, size) => backup(c.cdp, size, c.startServer) },
  {
    name: 'pace',
    about: 'темп комнаты: создание со «Своим», строка темпа, смена ведущим, сроки на «Новом событии», исход в быстрой комнате (127–132)',
    perSize: (c, size) => pace(c.cdp, size, c.startServer),
  },
  {
    name: 'no-guarantor',
    about: 'пари без гаранта: выбор в форме, совпали — окончательно, разошлись — сразу суд, «вы в суде», недоступно в комнате из двоих (133–141)',
    perSize: (c, size) => noGuarantor(c.cdp, size, c.startServer),
  },
  {
    name: 'auction',
    about: 'пари «Торг до …»: форма, встречные у участника и автора, «вас перебили», вдвое больше, «Принять сейчас», не состоялось, «Повторить», «История» (142–152)',
    perSize: (c, size) => auction(c.cdp, size, c.startServer),
  },
  {
    name: 'lots',
    about: '«Лот»: пусто, «Новый лот», торг и «вас перебили», комната с лотами, после торга у продавца и победителя, «Повторить» у продавца, суд, «Расчёт», «История» (160–167)',
    perSize: (c, size) => lots(c.cdp, size, c.startServer),
  },
  {
    name: 'choices',
    about: '«Выбор»: пусто, «Новый выбор», фаза вариантов, комната, фаза вкладов, итог, ничья и жребий, «Расчёт», «История», «Повторить» (170–179)',
    perSize: (c, size) => choices(c.cdp, size, c.startServer),
  },
  {
    name: 'members',
    about: 'выйти и «выбыл»: участники до и после, подтверждение, комната и событие выбывшего, отказ в выходе, вышел, заявка-возврат, «История» (180–190)',
    perSize: (c, size) => members(c.cdp, size, c.startServer),
  },
  {
    name: 'host',
    about: 'ведение: участники до и после у ведущей и участника, «Передать ведение», «Взять ведение можно с …», «Взять ведение», «История» (191–199)',
    perSize: (c, size) => host(c.cdp, size, c.startServer),
  },
  {
    name: 'close',
    about: 'закрыть комнату: подтверждение, отказ — что открыто, закрыта у ведущей и участника, «Мои комнаты», «История», открыть снова (200–206)',
    perSize: (c, size) => close(c.cdp, size, c.startServer),
  },
  {
    name: 'promises',
    about: 'пари на обещание: до (на сумму) и после — форма, окно, пари, «Позвать в чат», список, встречное, «Принять», «Расчёт» у обеих сторон, «История» (210–221)',
    perSize: (c, size) => promises(c.cdp, size, c.startServer),
  },
  {
    name: 'theme',
    about: 'тема в «Настройках»: как в системе, другая тема сразу и после перезагрузки без вспышки, «Мои комнаты» в ней, снова как в системе (T1–T3)',
    perSize: (c, size) => theme(c.cdp, size),
  },
  {
    name: 'summary',
    about: '«Сводка» по копиям комнат: с делами (порядок по сроку, баланс по валютам, «Скоро закроется», счётчики в меню), пустая, со старой комнатой (S1–S3)',
    perSize: (c, size) => summary(c.cdp, size),
  },
  {
    name: 'settings',
    about: '«Настройки» по группам: внешний вид, это устройство (комната → «Участники»), сервер свёрнут и раскрыт, о приложении (G1–G3)',
    perSize: (c, size) => settings(c.cdp, size),
  },
  {
    name: 'help',
    about: '«Справка»: разделы чипами, шаги, пример, подраздел раскрыт; «Как это работает?» у события, пари и лота — свой раздел (H1–H3)',
    perSize: (c, size) => help(c.cdp, size),
  },
  {
    name: 'news',
    about: '«Что нового»: свежая установка без точки, после обновления — точка в меню и «Настройках», открыли — «новое» и точки нет (W1–W2)',
    perSize: (c, size) => news(c.cdp, size),
  },
  {
    name: 'feedback',
    about: '«Сообщить об ошибке или идее»: из «Настроек» — форма и «Что приложится», отказ Воркера — текст на месте, отправлено одним отзывом при двойном касании, из «Справки» (F1–F4)',
    perSize: (c, size) => feedback(c.cdp, size),
  },
  {
    name: 'layout',
    about: 'меню: на 390 px — шапка, выехало по ☰, закрытие, комната из меню; на 1280 и 1920 px — развёрнуто и свёрнуто (21–23)',
    once: async (c) => {
      for (const size of [SIZES[0], ...WIDE]) await layout(c.cdp, size, c.server)
    },
  },
  { name: 'event-width', about: 'событие, «Новое событие» и комната (во всю область, без списка рядом) на ширинах 390 и 1024–2560 px (33–35, 37)', once: (c) => eventWidth(c.cdp, c.startServer) },
  { name: 'points', about: 'комната в очках (36)', once: (c) => points(c.cdp, c.startServer) },
  {
    name: 'crash',
    about: 'экран ошибки при испорченной копии комнаты, «Сообщить» — форма отзыва с текстом ошибки (42–43)',
    once: async (c) => {
      for (const size of SIZES) await crash(c.cdp, size)
    },
  },
]

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
  },
)
