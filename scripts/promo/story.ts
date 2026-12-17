// Сцены ролика по порядку (docs/ролик/сценарий.md). Каждая сцена ставит свою площадку (stage.ts) и
// возвращает дубли для монтажа; сцены не зависят друг от друга — любую можно переснять отдельно
// (npm run promo -- <имя>). В кадре — только выдуманные имена и суммы.
import { type Cdp, type ServerModule } from '../shots/common.ts'
import { END_SECONDS, endCard, HOOK_SECONDS, hookCard, INSTALL_SECONDS, installCard, TITLE_SECONDS, titleCard } from './cards.ts'
import type { Painter } from './film.ts'
import { Clip, SITE, type Phone, type Take } from './phone.ts'
import { DAY, HOUR, openStage, type Stage } from './stage.ts'

export type Studio = { cdp: Cdp; startServer: ServerModule['startServer']; painter: Painter; work: string; stills: string }
type Scene = { name: string; about: string; shoot: (studio: Studio) => Promise<Take[]> }

const PULLUPS = 'Боря подтянется 50 раз'
const PULLUPS_CHECK = 'Видео в общий чат, считаем вместе'
const RAIN = 'В субботу на даче будет дождь'

// Площадка на время сцены: сервер закрывается и при сбое
async function onStage(s: Studio, options: Parameters<typeof openStage>[2], act: (stage: Stage) => Promise<Take[]>): Promise<Take[]> {
  const stage = await openStage(s.cdp, s.startServer, options)
  try {
    return await act(stage)
  } finally {
    await stage.close()
    await s.cdp.closeContexts()
  }
}

// Пул «дождь на даче» со ставками друзей: между ставками — час, чтобы график вероятности шёл ступенями
async function rainPool(stage: Stage, bets: [string, string, number][]): Promise<string> {
  const closesAt = stage.now() + 2 * DAY
  const { event } = await stage.post<{ event: { id: string } }>('/events', 'Аня', {
    condition: RAIN,
    check: 'В полдень — фото неба в общий чат',
    closesAt,
    expectedAt: closesAt + HOUR,
  })
  for (const [who, outcome, amount] of bets) {
    stage.skip(HOUR)
    await stage.post(`/events/${event.id}/bets`, who, { outcome, amount })
  }
  return event.id
}

// Пари Гены «Боря не подтянется 50 раз»: Гена ставит 500 ₽ против 100 ₽ Бори (кэф 5 к 1 — как после
// встречного в сцене pari), гарант — ведущая Аня; Боря принял
async function pullupsOffer(stage: Stage): Promise<string> {
  const closesAt = stage.now() + HOUR
  const { offer } = await stage.post<{ offer: { id: string } }>('/offers', 'Гена', {
    condition: PULLUPS,
    check: PULLUPS_CHECK,
    side: 'no',
    odds: { a: 5, b: 1 },
    amount: 50000,
    to: stage.people['Боря'].memberId,
    guarantor: stage.people['Аня'].memberId,
    closesAt,
    expectedAt: closesAt + HOUR,
  })
  await stage.post(`/offers/${offer.id}/accept`, 'Боря', {})
  return offer.id
}

// Пари один на один, уже принятое и с окончательным исходом (обе стороны отметили одно и то же)
async function settledOffer(stage: Stage, author: string, taker: string, condition: string, amount: number, winner: 'author' | 'taker'): Promise<void> {
  const closesAt = stage.now() + HOUR
  const { offer } = await stage.post<{ offer: { id: string } }>('/offers', author, {
    condition,
    check: 'Фото в общий чат',
    odds: { a: 1, b: 1 },
    amount,
    to: stage.people[taker].memberId,
    guarantor: stage.people['Аня'].memberId,
    closesAt,
    expectedAt: closesAt + HOUR,
  })
  await stage.post(`/offers/${offer.id}/accept`, taker, {})
  stage.skip(3 * HOUR)
  await stage.post(`/offers/${offer.id}/mark`, author, { winner })
  await stage.post(`/offers/${offer.id}/mark`, taker, { winner })
}

const offerHref = (stage: Stage, id: string) => `${stage.href}/offer/${id}`
const confirm = { css: '.modal .button' }

// ─── 0. Крючок и название ────────────────────────────────────────────────────

async function opening(s: Studio): Promise<Take[]> {
  return [await s.painter.animate(s.work, 'hook', hookCard(), HOOK_SECONDS), await s.painter.animate(s.work, 'title', titleCard(), TITLE_SECONDS)]
}

// ─── 1. Вход по ссылке и первая ставка в пул ─────────────────────────────────

async function join(s: Studio): Promise<Take[]> {
  return onStage(s, { members: ['Вера', 'Гена', 'Дима', 'Лиза'] }, async (stage) => {
    await rainPool(stage, [
      ['Вера', '1', 30000],
      ['Гена', '2', 50000],
      ['Дима', '1', 20000],
      ['Лиза', '2', 40000],
    ])
    const soon = stage.now() + DAY
    await stage.post('/offers', 'Вера', {
      condition: 'Шашлык будет готов к семи',
      check: 'Часы у мангала',
      odds: { a: 1, b: 1 },
      amount: 20000,
      closesAt: soon,
      expectedAt: soon + HOUR,
      guarantor: stage.people['Дима'].memberId,
    })
    const anya = await stage.phone('Аня')
    await anya.goto(`${stage.href}/members`)
    const borya = await stage.guest('Боря')
    await borya.goto(stage.inviteHref)
    await borya.waitText('Вход в комнату „Дача“, ведущий — Аня')
    await borya.waitText('Ваше имя в комнате')

    const asks = await Clip.shoot(s.work, 'join-ask', borya, 'Бори', async (clip) => {
      clip.say('Заходи по ссылке|из чата')
      await clip.hold(900)
      await borya.type('Ваше имя в комнате', 'Боря', 90)
      await borya.tap('Попроситься')
      await borya.waitText('Ждём, пока ведущий впустит')
      await clip.hold(900)
    })
    await anya.waitText('Заявки (1)')
    const admits = await Clip.shoot(s.work, 'join-admit', anya, 'Ани', async (clip) => {
      clip.say('Ведущий впускает|только своих')
      await anya.reveal('Впустить')
      await clip.hold(900)
      await anya.tap('Впустить')
      await anya.waitGone('Заявки (1)')
      await clip.hold(900)
    })
    await borya.waitText(RAIN)
    await borya.still(`${s.stills}/01-komnata.png`)

    const bets = await Clip.shoot(s.work, 'pool', borya, 'Бори', async (clip) => {
      clip.say('Ты в комнате.|Вот споры друзей')
      await clip.hold(1200)
      await borya.tap(RAIN)
      await borya.waitText('На исход')
      clip.say('Пул: ставки|в общий банк')
      await clip.hold(1200)
      await borya.tap({ css: '.ticket-side:nth-of-type(2)' })
      await borya.type('Сумма, ₽', '500', 110)
      clip.say('Кэф — вероятность|по ставкам')
      await clip.hold(1100)
      await borya.tap('Поставить')
      await borya.waitText('при нынешних ставках получите')
      await clip.hold(800)
      await borya.tap(confirm)
      await borya.waitText('Ставка принята')
      await clip.hold(1300)
    })
    await borya.eval('scrollTo(0, 0)')
    await borya.still(`${s.stills}/02-pul.png`)
    return [asks, admits, bets]
  })
}

// ─── 2. Пари один на один: предложить, встречное, принять ────────────────────

async function pari(s: Studio): Promise<Take[]> {
  return onStage(s, {}, async (stage) => {
    await rainPool(stage, [
      ['Вера', '1', 30000],
      ['Лиза', '2', 40000],
    ])
    const gena = await stage.phone('Гена')
    const borya = await stage.phone('Боря')
    await gena.goto(stage.href)
    await gena.waitText(RAIN)

    const offers = await Clip.shoot(s.work, 'pari-offer', gena, 'Гены', async (clip) => {
      clip.say('Пари один на один')
      await clip.hold(500)
      await gena.tap('+ Спор')
      await gena.tap('Пари')
      await gena.waitText('Ваша сторона')
      await gena.type('Условие', PULLUPS, 42)
      await clip.cut(() => gena.fill('Как проверяем', PULLUPS_CHECK))
      await gena.tap('Не сбудется')
      await gena.type('Ваша сумма, ₽', '300', 90)
      await gena.tap('Боря')
      clip.say('Любой кэф —|хоть 3 к 1')
      await gena.tap('Ещё условия')
      await gena.type('Вы рискуете', '3', 110)
      await gena.reveal({ css: '.offer-summary' })
      await clip.hold(1000)
      await gena.tap('Предложить пари')
      await gena.waitText('Предложить пари?')
      await clip.hold(800)
      await gena.tap(confirm)
      await gena.waitText('открыто — приём до')
      await clip.hold(500)
    })

    await borya.goto(stage.href)
    await borya.waitText('Гена → вам')
    const counters = await Clip.shoot(s.work, 'pari-counter', borya, 'Бори', async (clip) => {
      clip.say('Принять —|или встречное')
      await clip.hold(900)
      await borya.tap(PULLUPS)
      await borya.waitText('Встречное', '.offer-ticket')
      await clip.hold(900)
      await borya.tap('Встречное', '.offer-ticket')
      await borya.waitText('Встречное — новое пари')
      await borya.type('Гена', '5', 110)
      clip.say('Боря хочет 5 к 1')
      await borya.reveal({ css: '.offer-summary' })
      await clip.hold(900)
      await borya.tap('Предложить встречное')
      await borya.waitText('Предложить встречное?')
      await clip.hold(700)
      await borya.tap(confirm)
      await borya.waitText('Встречное ждёт ответа автора')
      await clip.hold(600)
    })

    await gena.waitText('ждёт вашего ответа')
    await gena.eval('scrollTo(0, 0)')
    const accepts = await Clip.shoot(s.work, 'pari-accept', gena, 'Гены', async (clip) => {
      clip.say('По рукам!')
      await clip.hold(400)
      await gena.tap('Боря предлагает встречное')
      await gena.waitText('Встречное ждёт вашего ответа.')
      await gena.waitFor({ css: '.offer-ticket-pair > button:first-child:not(:disabled)' })
      await clip.hold(700)
      await gena.tap({ css: '.offer-ticket-pair > button:first-child' })
      await gena.waitText('кэф', '.modal')
      await clip.hold(800)
      await gena.tap(confirm)
      await gena.waitText('принято — ждём исхода к')
      clip.say('Пари записано —|не отвертишься')
      await gena.eval(`scrollTo({ top: 0, behavior: 'smooth' })`)
      await clip.hold(1500)
    })
    await gena.eval('scrollTo(0, 0)')
    await gena.still(`${s.stills}/03-pari.png`)
    return [offers, counters, accepts]
  })
}

// ─── 3. Исход: отметки сторон, гарант ────────────────────────────────────────

async function outcome(s: Studio): Promise<Take[]> {
  return onStage(s, {}, async (stage) => {
    const id = await pullupsOffer(stage)
    stage.skip(3 * HOUR)
    const borya = await stage.phone('Боря')
    const anya = await stage.phone('Аня')
    await borya.goto(offerHref(stage, id))
    await borya.waitText('Ждём отметок сторон')
    await borya.reveal('Прав соперник')

    const marks = await Clip.shoot(s.work, 'outcome-marks', borya, 'Бори', async (clip) => {
      clip.say('Срок вышел —|стороны отмечают исход')
      await clip.hold(1200)
      await borya.tap('Прав соперник')
      await borya.waitText('Вы отмечаете', '.modal')
      await clip.hold(900)
      await borya.tap(confirm)
      await borya.waitText('Ваша отметка: прав соперник')
      await clip.hold(700)
    })
    await stage.post(`/offers/${id}/mark`, 'Гена', { winner: 'author' })
    await anya.goto(offerHref(stage, id))
    await anya.waitText('Отметки сторон разошлись')
    await anya.reveal('Прав соперник')
    const decides = await Clip.shoot(s.work, 'outcome-guarantor', anya, 'Ани', async (clip) => {
      clip.say('Не сошлись?|Решает гарант')
      await clip.hold(1200)
      await anya.tap('Прав соперник')
      await anya.waitText('Утвердить', '.modal')
      await clip.hold(900)
      await anya.tap(confirm)
      await anya.waitText('Утверждено гарантом')
      await clip.hold(1200)
    })
    await anya.still(`${s.stills}/04-iskhod.png`)
    return [marks, decides]
  })
}

// ─── 4. Апелляция и суд присяжных ────────────────────────────────────────────

async function court(s: Studio): Promise<Take[]> {
  return onStage(s, {}, async (stage) => {
    const id = await pullupsOffer(stage)
    stage.skip(3 * HOUR)
    await stage.post(`/offers/${id}/mark`, 'Боря', { winner: 'taker' })
    await stage.post(`/offers/${id}/mark`, 'Гена', { winner: 'author' })
    await stage.post(`/offers/${id}/decide`, 'Аня', { winner: 'taker' })
    const gena = await stage.phone('Гена')
    await gena.goto(offerHref(stage, id))
    await gena.waitText('Утверждено гарантом')
    await gena.reveal('Подать апелляцию')

    const appeals = await Clip.shoot(s.work, 'court-appeal', gena, 'Гены', async (clip) => {
      clip.say('Не согласен?|Апелляция')
      await clip.hold(900)
      await gena.tap('Подать апелляцию')
      await gena.type('Причина апелляции', 'Два раза не дотянул до перекладины', 30)
      await gena.tap('Подать апелляцию')
      await gena.waitText('Апелляция одна на пари', '.modal')
      await clip.hold(800)
      await gena.tap(confirm)
      await gena.waitText('Суд · 3 места')
      clip.say('Суд: присяжные|по жребию')
      await gena.scroll({ css: 'section[aria-label="Суд"]', top: 150 })
      await clip.hold(1700)
    })
    await gena.still(`${s.stills}/05-sud.png`)

    const seats = (await stage.state()).offers.find((o) => o.id === id)?.outcome?.court?.seats ?? []
    const judges = seats.map((seat) => stage.byId(seat.member as string))
    const juror = judges.find((j) => j.name !== 'Аня') ?? judges[0]
    const phone = await stage.phone(juror.name)
    await phone.goto(offerHref(stage, id))
    await phone.waitText('Вы в суде: голос до')
    await phone.reveal({ css: '[aria-label="Ваш голос"]' })
    const votes = await phone.eval<string[]>(`[...document.querySelectorAll('[aria-label="Ваш голос"] button')].map((b) => b.innerText.trim())`)
    console.log(`  суд: ${judges.map((j) => j.name).join(', ')}; в кадре — ${juror.name}; голоса: ${votes.join(' | ')}`)
    const verdict = await Clip.shoot(s.work, 'court-vote', phone, owner(juror.name), async (clip) => {
      clip.say('Как было на самом деле?')
      await clip.hold(1100)
      await phone.tap(votes[0], '[aria-label="Ваш голос"]')
      await phone.waitText('Голос не изменить.', '.modal')
      await clip.hold(800)
      await phone.tap(confirm)
      await phone.waitText('голос:')
      await clip.cut(async () => {
        for (const judge of judges) if (judge !== juror) await stage.post(`/offers/${id}/judge`, judge.name, { verdict: 'keep' })
        await phone.waitText('Решение суда')
      })
      clip.say('Решение суда —|окончательное')
      await clip.hold(1700)
    })
    return [appeals, verdict]
  })
}

// Чей телефон — в родительном падеже, для метки над рамкой
function owner(name: string): string {
  return ({ Аня: 'Ани', Боря: 'Бори', Вера: 'Веры', Гена: 'Гены', Дима: 'Димы', Лиза: 'Лизы' } as Record<string, string>)[name] ?? name
}

// ─── 5. Расчёт: кто кому, меньше переводов, «Перевёл» — «Получил» ────────────

async function settle(s: Studio): Promise<Take[]> {
  return onStage(s, { settleMode: 'fewest' }, async (stage) => {
    // Гена проиграл Боре 500 ₽, Боря — Вере 300 ₽, Вера — Гене 200 ₽: три долга сводятся в два перевода
    const id = await pullupsOffer(stage)
    stage.skip(3 * HOUR)
    await stage.post(`/offers/${id}/mark`, 'Боря', { winner: 'taker' })
    await stage.post(`/offers/${id}/mark`, 'Гена', { winner: 'taker' })
    await settledOffer(stage, 'Вера', 'Боря', 'Шашлык будет готов к семи', 30000, 'author')
    await settledOffer(stage, 'Гена', 'Вера', 'Доедем до озера за два часа', 20000, 'author')
    const gena = await stage.phone('Гена')
    const borya = await stage.phone('Боря')
    await gena.goto(stage.href)
    await gena.waitText('Расчёт', '.room-tabs')

    const pays = await Clip.shoot(s.work, 'settle-pay', gena, 'Гены', async (clip) => {
      clip.say('Расчёт: кто кому сколько')
      await clip.hold(600)
      await gena.tap('Расчёт', '.room-tabs')
      await gena.waitText('Кто кому')
      await clip.hold(1200)
      clip.say('Меньше переводов:|долги сведены')
      await gena.scroll({ css: '.settle-who', top: 110 })
      await clip.hold(1400)
      clip.say('Отдал — жми «Перевёл»')
      await gena.tap('Перевёл')
      await gena.waitText('Вы перевели', '.modal')
      await clip.hold(800)
      await gena.tap(confirm)
      await gena.waitText('ждёт «Получил»')
      await clip.hold(1100)
    })
    await gena.still(`${s.stills}/06-raschet.png`)

    await borya.goto(`${stage.href}/settle`)
    await borya.waitText('отметил(а) «Перевёл»')
    await borya.scroll({ css: '.settle-who', top: 110 }, 400)
    const gets = await Clip.shoot(s.work, 'settle-get', borya, 'Бори', async (clip) => {
      clip.say('Друг подтверждает:|«Получил»')
      await clip.hold(1200)
      await borya.tap('Получил')
      await clip.hold(700)
      if (await borya.eval<boolean>(`!!document.querySelector('.modal .button')`)) {
        await clip.hold(500)
        await borya.tap(confirm)
      }
      await borya.waitGone('отметил(а) «Перевёл»')
      await clip.hold(1400)
    })
    return [pays, gets]
  })
}

// ─── 6. Ещё есть: торг, лот, «Выбор», очки, «Сводка», установка ──────────────

// Короткий дубль готового экрана: подпись и лёгкая прокрутка
async function glance(s: Studio, name: string, phone: Phone, caption: string, scrollBy: number): Promise<Take> {
  return Clip.shoot(s.work, name, phone, 'Бори', async (clip) => {
    clip.say(caption)
    await clip.hold(1000)
    if (scrollBy) await phone.scroll(scrollBy, 600)
    await clip.hold(scrollBy ? 750 : 1350)
  })
}

async function more(s: Studio): Promise<Take[]> {
  const takes = await onStage(s, {}, async (stage) => {
    const { choice } = await stage.post<{ choice: { id: string } }>('/choices', 'Аня', {
      question: 'Куда едем в июле?',
      options: ['Алтай', 'Карелия', 'Байкал'],
      optionsUntil: stage.now() + 11 * 60 * 1000,
      closesAt: stage.now() + 2 * DAY,
    })
    stage.skip(12 * 60 * 1000) // варианты собраны — идут вклады
    for (const [who, option, amount] of [['Вера', '1', 50000], ['Гена', '2', 80000], ['Дима', '1', 40000], ['Лиза', '3', 30000]] as const) {
      await stage.post(`/choices/${choice.id}/stake`, who, { option, amount })
    }
    const closesAt = stage.now() + DAY
    const { offer } = await stage.post<{ offer: { id: string } }>('/offers', 'Дима', {
      condition: 'Лиза обгонит Диму на велосипеде',
      check: 'Заезд до реки и обратно',
      auction: { start: 30000 },
      amount: 30000,
      closesAt,
      expectedAt: closesAt + HOUR,
    })
    await stage.post(`/offers/${offer.id}/bid`, 'Вера', { amount: 30000 })
    await stage.post(`/offers/${offer.id}/bid`, 'Гена', { amount: 40000 })
    await stage.post(`/offers/${offer.id}/bid`, 'Лиза', { amount: 60000 })
    const { lot } = await stage.post<{ lot: { id: string } }>('/lots', 'Вера', { title: 'Палатка на двоих', start: 150000, closesAt })
    await stage.post(`/lots/${lot.id}/bid`, 'Гена', { amount: 200000 })
    await stage.post(`/lots/${lot.id}/bid`, 'Дима', { amount: 230000 })
    const soon = stage.now() + DAY
    await stage.post('/offers', 'Гена', {
      condition: PULLUPS,
      check: PULLUPS_CHECK,
      side: 'no',
      odds: { a: 3, b: 1 },
      amount: 30000,
      to: stage.people['Боря'].memberId,
      guarantor: stage.people['Аня'].memberId,
      closesAt: soon,
      expectedAt: soon + HOUR,
    })

    const borya = await stage.phone('Боря')
    const show = async (path: string, wait: string) => {
      await borya.goto(stage.href + path)
      await borya.waitText(wait)
      await borya.eval('scrollTo(0, 0)')
    }
    await show(`/offer/${offer.id}`, 'Лиза обгонит Диму')
    await borya.waitText('600 ₽')
    const auction = await glance(s, 'more-auction', borya, 'Торг: кто поставит|больше', 260)
    await show(`/lot/${lot.id}`, 'Палатка на двоих')
    await borya.waitText('2 300 ₽')
    const lots = await glance(s, 'more-lot', borya, 'Лот: продай вещь|с торга', 0)
    await show(`/choice/${choice.id}`, 'Куда едем в июле?')
    await borya.waitText('Карелия')
    const choices = await glance(s, 'more-choice', borya, 'Выбор: решают вклады', 0)
    await borya.goto(`${SITE}#/`)
    await borya.waitText('Дача')
    await borya.waitText(PULLUPS)
    const summary = await glance(s, 'more-summary', borya, 'Сводка: что ждёт тебя', 0)
    return [auction, lots, choices, summary]
  })
  const points = await onStage(s, { name: 'Шахматы по пятницам', currency: 'PTS', members: ['Боря', 'Вера', 'Гена'] }, async (stage) => {
    const game = async (author: string, taker: string, guarantor: string, condition: string, amount: number, winner: 'author' | 'taker') => {
      const closesAt = stage.now() + HOUR
      const { offer } = await stage.post<{ offer: { id: string } }>('/offers', author, {
        condition,
        check: 'Партия в пятницу',
        odds: { a: 1, b: 1 },
        amount,
        to: stage.people[taker].memberId,
        guarantor: stage.people[guarantor].memberId,
        closesAt,
        expectedAt: closesAt + HOUR,
      })
      await stage.post(`/offers/${offer.id}/accept`, taker, {})
      stage.skip(3 * HOUR)
      await stage.post(`/offers/${offer.id}/mark`, author, { winner })
      await stage.post(`/offers/${offer.id}/mark`, taker, { winner })
    }
    await game('Боря', 'Аня', 'Вера', 'Выиграю у Ани белыми', 30, 'author')
    await game('Гена', 'Вера', 'Аня', 'Поставлю мат за 20 ходов', 20, 'taker')
    await game('Боря', 'Гена', 'Аня', 'Сведу партию вничью', 10, 'taker')
    const borya = await stage.phone('Боря')
    await borya.goto(`${stage.href}/settle`)
    await borya.waitText('Таблица очков')
    return [await glance(s, 'more-points', borya, 'Комната на очки —|совсем без денег', 0)]
  })
  const install = await s.painter.animate(s.work, 'more-install', installCard(), INSTALL_SECONDS)
  return [...takes.slice(0, 3), ...points, takes[3], install]
}

// ─── Финал ───────────────────────────────────────────────────────────────────

async function ending(s: Studio): Promise<Take[]> {
  return [await s.painter.animate(s.work, 'end', endCard(), END_SECONDS)]
}

export const SCENES: Scene[] = [
  { name: 'opening', about: 'крючок: спор в чате — и название', shoot: opening },
  { name: 'join', about: 'вход по ссылке-приглашению, ведущий впускает, первая ставка в пул', shoot: join },
  { name: 'pari', about: 'пари один на один: предложить с кэфом 3 к 1, встречное 5 к 1, принять', shoot: pari },
  { name: 'outcome', about: 'исход пари: отметки сторон разошлись — решает гарант', shoot: outcome },
  { name: 'court', about: 'апелляция и суд присяжных по жребию', shoot: court },
  { name: 'settle', about: '«Расчёт»: кто кому, меньше переводов, «Перевёл» — «Получил»', shoot: settle },
  { name: 'more', about: 'ещё есть: торг, лот, «Выбор», комната на очки, «Сводка», установка на телефон', shoot: more },
  { name: 'ending', about: 'финал: название, призыв, «без денег в приложении»', shoot: ending },
]
