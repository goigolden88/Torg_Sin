import { api, Device, FEED, fits, HISTORY_COUNT, PASSWORD, pickPoint, SITE, sleep, type Cdp, type ServerModule, type Size } from './common.ts'

// «История» (#72). Свой запасной сервер с подставными часами: «исход к» — сдвигом часов. Комната «Поход
// на Ладогу»: Аня — ведущая, Боря, Вера, Гена (выдуманные). Сначала пусто: числа у вкладки «История»
// нет, экран — «Прошедших событий, пари, лотов и выборов пока нет». Потом: пари 1 Аня — Боря, прав Боря (Аня −300 ₽);
// пари 2 Вера — Аня, права Аня (+900 ₽) — окончательно сразу; пари 3 Вера → Боря отозвано (Аня не
// участвовала); событие Бори отменено им самим; событие Веры с её ставкой — идёт; пари 4 Аня — Гена —
// решает гарант (не прошедшее); пари 5 Боря — Вера, прав Боря (+200 ₽), через час после пари 2. В комнате —
// 8 у вкладки «История» (с тремя пари прошлых кварталов — ниже), прошедшее — внизу ленты (#169); «История» — итоги и список, «График итогов» (Р-57:
// три точки, концы линий — «Итоги», подсказка последней точки), «С моим участием»; из «Истории» — пари,
// «Назад» — снова «История».
// Сезоны (Р-59): часы сервера — середина известного квартала, от дня запуска не зависят. Сначала ноябрь 2025
// (Аня и Боря — поровну, +400 ₽), потом август 2026 (Боря +1 200 ₽ у Ани), потом ноябрь 2026 — пять споров выше.
// Споров в нынешнем квартале ещё нет — выбрано «Всё время», и опрос сервера выбор не меняет; открыта заново —
// «Квартал»; год и всё время; «Победители кварталов и лет». «Позвать в чат» с местами (Р-62): за выбранное и за
// последний законченный; в квартале только отозванное — «итоги пока не менялись»; в конце часы — январь 2027:
// 2026 год в списке, сообщение — про год с лучшим в 4-м квартале, у друга ссылка из него открывает «Историю».
// Карточка участника (Р-60): из «Итогов» по имени — счёт, пулы «против», «угадал(а)», выигрыш, список пари; своя;
// пустая — у новичка с именем в 30 знаков, из «Участников»; «Назад» — в «Историю», «Расчёт», «Участники»; 320 px; у
// друга счёт наоборот
export async function history(cdp: Cdp, size: Size, startServer: ServerModule['startServer']) {
  console.log(`История, ${size.width} px`)
  const HOUR = 60 * 60 * 1000
  const QUARTERS = { autumn25: Date.UTC(2025, 10, 15, 9), summer26: Date.UTC(2026, 7, 15, 9), autumn26: Date.UTC(2026, 10, 15, 9) }
  let shift = QUARTERS.autumn25 - Date.now()
  const clock = () => Date.now() + shift
  const server = await startServer({ file: ':memory:', password: PASSWORD, port: 0, now: clock })
  try {
    const room = await api<{ roomId: string; invite: string; key: string; memberId: string }>(server, '/rooms', '', {
      password: PASSWORD,
      name: 'Поход на Ладогу',
      currency: 'RUB',
      hostName: 'Аня',
    })
    const rooms = `/rooms/${room.roomId}`
    const join = async (name: string) => {
      const j = await api<{ memberId: string; key: string }>(server, `${rooms}/join`, '', { invite: room.invite, name })
      await api(server, `${rooms}/admit`, room.key, { request: j.memberId })
      return j
    }
    const borya = await join('Боря')
    const vera = await join('Вера')
    const gena = await join('Гена')
    const roomHref = `${SITE}#/room/${room.roomId}`
    const historyHref = `${roomHref}/history`
    const MAIN = '.detail'
    const GOING = '.feed-card:not(.is-final)'
    const noScroll = async (where: string) => {
      const scroll = await host.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) throw new Error(`${where} на ${size.width} px: прокрутка вбок ${scroll} px`)
    }
    // Нажимаемое на экране — не ниже 44 px
    const tall = async (where: string) => {
      const low = await host.eval<number>(
        `[...document.querySelectorAll('.history a, .history label, .history summary, .history button, .room-tab')].filter((b) => b.offsetParent !== null && b.getBoundingClientRect().height < 44).length`,
      )
      if (low > 0) throw new Error(`${where} на ${size.width} px: нажимаемого ниже 44 px — ${low}`)
    }
    // Замер (#174): строки «Итогов» и прошедшего не вылезают и не за краем окна
    const fit = async (where: string) => {
      const bad = await host.eval<string[]>(fits('.lead-row, .lead-name, .lead-total, .history-row, .history-row > span, .history-filter label, .season-pick .seg-button, .season-pick .hint, .season-list li, .season-winners summary, .history .chat-call .button, .history .chat-call p','.history-filter, .season-pick .seg'))
      if (bad.length > 0) throw new Error(`${where} на ${size.width} px:\n${bad.join('\n')}`)
    }
    // Выбор периода (Р-59): три кнопки в одной строке, выбрана одна — label; под ними — caption
    const picked = async (label: string, caption: string, where: string) => {
      await host.waitIn('.season-pick .hint', caption)
      const seg = await host.eval<{ tops: number[]; on: string[] }>(`(() => {
        const all = [...document.querySelectorAll('.season-pick .seg-button')]
        return { tops: all.map((b) => Math.round(b.getBoundingClientRect().top)), on: all.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.innerText.trim()) }
      })()`)
      if (seg.on.join() !== label) throw new Error(`${where} на ${size.width} px: выбрано «${seg.on.join()}», а нужно «${label}»`)
      if (seg.tops.length !== 3 || new Set(seg.tops).size !== 1) throw new Error(`${where} на ${size.width} px: кнопки выбора не в строке — ${JSON.stringify(seg.tops)}`)
    }
    // «Итоги» (место, имя, сумма, основание) — ровно expected; концы линий графика — те же суммы
    const totals = async (expected: string[], where: string) => {
      const read = (js: string) => host.eval<string[]>(`${js}.map((t) => t.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())`)
      const rows = await read(`[...document.querySelectorAll('.history-totals .lead-row')].map((r) => r.innerText)`)
      if (JSON.stringify(rows) !== JSON.stringify(expected)) throw new Error(`${where} на ${size.width} px: «Итоги» ${JSON.stringify(rows)}, а нужно ${JSON.stringify(expected)}`)
      const ends = await read(`[...document.querySelectorAll('.totals-end')].map((el) => el.innerText)`)
      const leads = await read(
        `[...document.querySelectorAll('.history-totals .lead-row')].map((r) => r.querySelector('.lead-name').firstChild.textContent + (r.classList.contains('mine') ? ' (вы)' : '') + ' ' + r.querySelector('.lead-total strong').innerText)`,
      )
      if (JSON.stringify(ends) !== JSON.stringify(leads)) throw new Error(`${where} на ${size.width} px: концы линий ${JSON.stringify(ends)}, а «Итоги» ${JSON.stringify(leads)}`)
    }
    // «График итогов» (Р-57): подписи в конце линий и подсказка не вылезают и не за краем окна; подписи не
    // наезжают друг на друга и не выходят из рамки графика; конец каждой линии — итог из «Итогов»
    const chartFits = async (where: string) => {
      const bad = await host.eval<string[]>(fits('.totals-fold summary, .totals-end, .totals-end-name, .totals-chart .chart-tip-head, .totals-chart .chart-key, .totals-y span', '.totals-fold'))
      bad.push(
        ...(await host.eval<string[]>(`(() => {
          const out = []
          const frame = document.querySelector('.totals-frame').getBoundingClientRect()
          const ends = [...document.querySelectorAll('.totals-end')].map((el) => ({ text: el.innerText.replace(/\\s+/g, ' '), r: el.getBoundingClientRect() }))
          ends.forEach((a, i) => {
            if (a.r.top < frame.top - 0.5 || a.r.bottom > frame.bottom + 0.5) out.push('подпись вне рамки графика: «' + a.text + '»')
            for (const b of ends.slice(i + 1))
              if (a.r.bottom > b.r.top + 0.5 && b.r.bottom > a.r.top + 0.5) out.push('подписи наезжают: «' + a.text + '» и «' + b.text + '»')
          })
          return out
        })()`)),
      )
      if (bad.length > 0) throw new Error(`${where} на ${size.width} px:\n${bad.join('\n')}`)
    }
    const absent = async (selector: string, text: string, where: string) => {
      const seen = await host.eval<boolean>(`(document.querySelector(${JSON.stringify(selector)})?.innerText ?? '').includes(${JSON.stringify(text)})`)
      if (seen) throw new Error(`${where} на ${size.width} px: «${text}» осталось`)
    }

    // «Позвать в чат» (Р-62) внутри блока where: нажать, «Скопировано», сообщение из буфера. «Поделиться» убрано,
    // как в chatCall (common.ts); на «Истории» кнопок две — ищем в своём блоке
    const calledIn = async (where: string) => {
      const height = await host.eval<number>(`(() => {
        Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
        const button = document.querySelector(${JSON.stringify(where + ' .chat-call button')})
        button?.click()
        return button?.getBoundingClientRect().height ?? 0
      })()`)
      if (height < 44) throw new Error(`История на ${size.width} px: «Позвать в чат» в ${where} — ${height} px, а нужно не ниже 44`)
      await host.waitIn(where + ' .chat-call', 'Скопировано — вставьте в чат компании')
      return host.eval<string>(`navigator.clipboard.readText().then((t) => t.replace(/\\u00a0/g, ' '))`)
    }
    const called = async (where: string, message: string) => {
      const copied = await calledIn(where)
      if (copied !== message) throw new Error(`История на ${size.width} px: в буфере «${copied}», а ждали «${message}»`)
    }

    // На устройство Ани — ссылкой для другого устройства
    const host = await Device.open(cdp, size, 'Аня', { clipboard: true })
    const { token } = await api<{ token: string }>(server, `${rooms}/device`, room.key, {})
    await host.goto(`${SITE}#/device/${room.roomId}/${token}?server=${encodeURIComponent(server.url)}`)
    await host.waitText('Открыть комнату здесь')
    await host.press('Открыть комнату здесь')
    await host.waitText('Участники')

    // Пусто: у вкладки «История» числа нет, экран — «пока нет»
    await host.waitText('Споров пока нет')
    if (await host.eval<boolean>(`!!document.querySelector(${JSON.stringify(HISTORY_COUNT)})`)) throw new Error('Комната без прошедшего: у «Истории» число')
    await host.goto(historyHref)
    await host.waitIn(MAIN, 'Прошедших событий, пари, лотов и выборов пока нет')
    await noScroll('История: пусто')
    await host.shot('120-istoriya-pusto')

    // Споры через сервер: пари — принять сразу, «исход к» — через час после «приём до»
    const offer = async (key: string, takerKey: string | null, body: object) => {
      const closesAt = clock() + HOUR
      const { offer } = await api<{ offer: { id: string } }>(server, `${rooms}/offers`, key, { closesAt, expectedAt: closesAt + HOUR, odds: { a: 1, b: 1 }, ...body })
      if (takerKey) await api(server, `${rooms}/offers/${offer.id}/accept`, takerKey, {})
      return offer.id
    }
    const mark = (id: string, key: string, winner: 'author' | 'taker') => api(server, `${rooms}/offers/${id}/mark`, key, { winner })

    // Прошлые кварталы: ноябрь 2025 — Аня и Боря поровну, август 2026 — выиграл Боря
    const boat = await offer(room.key, vera.key, { condition: 'Лодку успеем починить до льда', check: 'Спустим на воду', amount: 40000, to: vera.memberId, guarantor: gena.memberId })
    const snow = await offer(borya.key, gena.key, { condition: 'Снег ляжет раньше декабря', check: 'Смотрим у маяка', amount: 40000, to: gena.memberId, guarantor: vera.memberId })
    shift += 3 * HOUR
    for (const [id, a, b] of [[boat, room.key, vera.key], [snow, borya.key, gena.key]]) {
      await mark(id, a, 'author')
      await mark(id, b, 'author')
    }
    shift = QUARTERS.summer26 - Date.now()
    const swim = await offer(room.key, borya.key, { condition: 'Переплывём залив туда и обратно', check: 'Лодка рядом', amount: 120000, to: borya.memberId, guarantor: gena.memberId })
    shift += 3 * HOUR
    await mark(swim, room.key, 'taker')
    await mark(swim, borya.key, 'taker')
    shift = QUARTERS.autumn26 - Date.now()

    // Нынешний квартал ещё пуст — «История» открыта на «Всём времени»; «Квартал» — «пока нет» вместо списка
    await host.goto(roomHref)
    await host.waitIn(HISTORY_COUNT, '3')
    await host.press('История')
    await picked('Всё время', 'Всё время: с первого окончательного спора', 'История: квартал пуст')
    await host.press('Квартал')
    await host.waitIn('.history-totals', 'В этом квартале окончательных споров пока нет')
    await picked('Квартал', '4-й квартал 2026: 1 октября — 31 декабря, по московскому времени', 'История: пустой квартал')
    if (await host.eval<boolean>(`!!document.querySelector('.history-totals .lead-row, .totals-chart, .history-totals .chat-call')`)) throw new Error(`Пустой квартал на ${size.width} px: есть список, график или «Позвать в чат»`)
    await noScroll('История: пустой квартал')
    await host.shot('122g-pustoy-kvartal')
    // В квартале кончилось только то, что итогов не меняет (пари отозвано), — так и сказано (Р-62)
    const revoked = await offer(vera.key, null, { condition: 'Боря первым увидит нерпу', check: 'Фото в общий чат', amount: 10000, to: borya.memberId, guarantor: gena.memberId })
    await api(server, `${rooms}/offers/${revoked}/revoke`, vera.key, {})
    await host.waitIn('.history-totals', 'В этом квартале итоги пока не менялись')
    if (await host.eval<boolean>(`!!document.querySelector('.history-totals .chat-call')`)) throw new Error(`Квартал без изменений на ${size.width} px: есть «Позвать в чат»`)
    await noScroll('История: итоги не менялись')
    await host.shot('122i-itogi-ne-menyalis')
    await host.press('Всё время')

    const lost = await offer(room.key, borya.key, { condition: 'Дойдём до маяка за день', check: 'Время по трекеру', amount: 30000, to: borya.memberId, guarantor: gena.memberId })
    const won = await offer(vera.key, room.key, { condition: 'На озере будет шторм', check: 'Прогноз и вид с берега', amount: 90000, to: room.memberId, guarantor: gena.memberId })
    const guarded = await offer(room.key, gena.key, { condition: 'Уха будет готова к восьми', check: 'Часы у костра', amount: 20000, to: gena.memberId, guarantor: borya.memberId })
    const fire = await offer(borya.key, vera.key, { condition: 'Костёр разожжём с одной спички, даже если всю ночь шёл дождь и дул ветер', check: 'Видео в чат', amount: 20000, to: vera.memberId, guarantor: gena.memberId })
    const closesAt =clock() + 24 * HOUR
    const { event: cancelled } = await api<{ event: { id: string } }>(server, `${rooms}/events`, borya.key, {
      condition: 'Палатки поставим до темноты',
      check: 'Фото лагеря в чат',
      closesAt,
      expectedAt: closesAt + HOUR,
    })
    await api(server, `${rooms}/events/${cancelled.id}/bets`, borya.key, { outcome: '1', amount: 20000 })
    await api(server, `${rooms}/events/${cancelled.id}/cancel`, borya.key, {})
    const { event: live } = await api<{ event: { id: string } }>(server, `${rooms}/events`, vera.key, {
      condition: 'Комары не дадут уснуть',
      check: 'Голосуем утром',
      closesAt,
      expectedAt: closesAt + HOUR,
    })
    await api(server, `${rooms}/events/${live.id}/bets`, room.key, { outcome: '1', amount: 50000 })
    shift += 3 * HOUR // «исход к» настал у всех пари
    // Три окончательных пари — с часом между ними: точки «Графика итогов» (Р-57) по времени
    await mark(lost, room.key, 'taker')
    await mark(lost, borya.key, 'taker')
    shift += HOUR
    await mark(won, vera.key, 'taker')
    await mark(won, room.key, 'taker')
    shift += HOUR
    await mark(fire, borya.key, 'author')
    await mark(fire, vera.key, 'author')
    await mark(guarded, room.key, 'author')
    await mark(guarded, gena.key, 'taker') // разошлись — решает гарант Боря

    // Экран открыт на «Всём времени»; в квартале появились споры — опрос сервера выбор не меняет
    await host.waitIn(MAIN, 'Костёр разожжём с одной спички')
    await picked('Всё время', 'Всё время: с первого окончательного спора', 'История: споры появились при открытом экране')

    // Комната (#169): у вкладки «История» — 8; идущее — в ленте сверху, прошедшее — окончательными карточками внизу
    await host.goto(roomHref)
    await host.waitIn(HISTORY_COUNT, '8')
    await host.waitIn(GOING, 'Комары не дадут уснуть')
    await host.waitIn(FEED, 'Уха будет готова к восьми')
    const going = await host.eval<string>(`[...document.querySelectorAll(${JSON.stringify(GOING)})].map((c) => c.innerText).join('\\n')`)
    for (const text of ['Палатки поставим до темноты', 'Дойдём до маяка за день', 'На озере будет шторм', 'Боря первым увидит нерпу', 'Костёр разожжём с одной спички'])
      if (going.includes(text)) throw new Error(`Комната с прошедшим на ${size.width} px: «${text}» — среди идущих`)
    const finals = await host.eval<number>(`document.querySelectorAll('.feed-card.is-final').length`)
    if (finals !== 8) throw new Error(`Комната с прошедшим на ${size.width} px: окончательных в ленте — ${finals}`)
    await noScroll('Комната с вкладкой «История»')
    await tall('Комната с вкладкой «История»')
    await host.shot('121-komnata-istoriya')

    // «История»: выбран нынешний квартал (Р-59), итоги по убыванию, прошедшее новое сверху с исходом и моим результатом
    await host.press('История')
    await host.waitIn(MAIN, 'Итоги')
    await picked('Квартал', '4-й квартал 2026: 1 октября — 31 декабря, по московскому времени', 'История')
    for (const text of [
      'Аня',
      '+600 ₽',
      'по 2 пари',
      'Дойдём до маяка за день',
      'Пари · исход: Не сбылось',
      '−300 ₽',
      'На озере будет шторм',
      '+900 ₽',
      'Пари · исход: не состоялось — отозвано',
      'вы не участвовали',
      'Событие · исход: отменено',
      'Все · 8',
      'С моим участием · 4',
    ])
      await host.waitIn(MAIN, text)
    await absent(MAIN, 'Комары не дадут уснуть', 'История')
    await absent(MAIN, 'Уха будет готова к восьми', 'История')
    // Строка прошедшего — карточкой: «Пари · исход: …» и дата сверху, условие, «Ваш результат: …»
    const row = await host.eval<string>(`[...document.querySelectorAll('.history-row')].map((r) => r.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim()).find((t) => t.includes('Дойдём до маяка')) ?? ''`)
    if (!/^Пари · исход: Не сбылось \d\d\.\d\d\.\d{4} Дойдём до маяка за день Ваш результат: −300 ₽$/.test(row)) throw new Error('История: строка пари — ' + row)
    await noScroll('История')
    await tall('История')
    await fit('История')
    await host.shot('122-istoriya')

    // «График итогов» (Р-57): строка под «Итогами» — на телефоне свёрнута, шире развёрнута; три окончательных
    // пари — три точки; своя линия выделена; подписи — имя и итог, как в «Итогах»
    const open = await host.eval<boolean | null>(`document.querySelector('.totals-fold')?.open ?? null`)
    if (open === null) throw new Error(`История на ${size.width} px: нет строки «График итогов»`)
    if (open !== size.width >= 600) throw new Error(`История на ${size.width} px: «График итогов» ${open ? 'развёрнут' : 'свёрнут'}`)
    await host.waitIn('.totals-fold summary', 'окончательных споров — 3')
    // Строка — <summary>, не кнопка: нажатие — по ней самой
    if (!open) await host.eval(`document.querySelector('.totals-fold summary').click()`)
    await host.waitIn('.totals-ends', 'Аня (вы)')
    if ((await host.eval<number>(`document.querySelectorAll('.totals-line-mine').length`)) !== 1) throw new Error(`График итогов на ${size.width} px: своей линии нет`)
    // «Итоги» (#174) квартала: место, имя (свой — пометкой «вы»), итог с основанием; без споров — ноль
    await totals(['1 Аня вы +600 ₽ по 2 пари', '2 Боря +500 ₽ по 2 пари', '3 Гена 0 ₽', '4 Вера −1 100 ₽ по 2 пари'], 'Итоги за квартал')
    // Касание последней точки (на компьютере — наведение): дата, спор, изменения итогов в нём
    await pickPoint(host, 1, size.width >= 1024)
    await host.waitIn('.totals-chart .chart-tip', 'Итоги в этом споре')
    const tip = await host.eval<string>(`document.querySelector('.totals-chart .chart-tip').innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim()`)
    if (!/^\d\d\.\d\d\.\d{4} · Пари: Костёр разожжём с одной спички, даже если всю ночь шёл дождь… Итоги в этом споре: Боря \+200 ₽ Вера −200 ₽$/.test(tip))
      throw new Error(`График итогов на ${size.width} px: подсказка — ${tip}`)
    await noScroll('График итогов')
    await tall('График итогов')
    await chartFits('График итогов')
    await host.shot('122a-grafik-itogov')
    const narrow = async (where: string, shot: string) => {
      if (size.width >= 600) return
      await host.resize({ name: '320', width: 320, height: 700 })
      await sleep(200)
      await noScroll(`${where} (320 px)`)
      await tall(`${where} (320 px)`)
      await fit(`${where} (320 px)`)
      await chartFits(`${where}: график (320 px)`)
      const tops = await host.eval<number[]>(`[...document.querySelectorAll('.season-pick .seg-button')].map((b) => Math.round(b.getBoundingClientRect().top))`)
      if (new Set(tops).size !== 1) throw new Error(`${where} на 320 px: кнопки выбора не в строке — ${JSON.stringify(tops)}`)
      await host.shot(shot)
      await host.resize(size)
      await sleep(200)
    }
    await narrow('История', '122-istoriya')
    // Гена в квартале не играл — в сообщении его нет
    await called('.history-totals', `„Поход на Ладогу“, 4-й квартал 2026, пока так: 1. Аня +600 ₽, 2. Боря +500 ₽, 3. Вера −1 100 ₽. Посмотрите: ${historyHref}`)

    // Год и всё время (Р-59): «Итоги» и график меняются вместе, точка графика не выбрана; «Скопировано» от прошлого
    // периода не остаётся
    const period = async (label: string, caption: string, count: number, expected: string[], shot: string) => {
      await host.press(label)
      await picked(label, caption, 'История')
      await absent('.history-totals', 'Скопировано', `История, «${label}»`)
      await host.waitIn('.totals-fold summary', `окончательных споров — ${count}`)
      await host.waitIn('.totals-chart .chart-tip', 'Нажмите на точку графика')
      await totals(expected, `Итоги, «${label}»`)
      await noScroll(`История, «${label}»`)
      await tall(`История, «${label}»`)
      await fit(`История, «${label}»`)
      await chartFits(`График итогов, «${label}»`)
      await host.shot(shot)
    }
    await period(
      'Год',
      '2026 год: 1 января — 31 декабря, по московскому времени',
      4,
      ['1 Боря +1 700 ₽ по 3 пари', '2 Гена 0 ₽', '3 Аня вы −600 ₽ по 3 пари', '4 Вера −1 100 ₽ по 2 пари'],
      '122d-god',
    )
    await called('.history-totals', `„Поход на Ладогу“, 2026 год, пока так: 1. Боря +1 700 ₽, 2. Аня −600 ₽, 3. Вера −1 100 ₽. Посмотрите: ${historyHref}`)
    await period(
      'Всё время',
      'Всё время: с первого окончательного спора',
      6,
      ['1 Боря +2 100 ₽ по 4 пари', '2 Аня вы −200 ₽ по 4 пари', '3 Гена −400 ₽ по 1 пари', '4 Вера −1 500 ₽ по 3 пари'],
      '122e-vsyo-vremya',
    )
    await called('.history-totals', `„Поход на Ладогу“, итоги за всё время: 1. Боря +2 100 ₽, 2. Аня −200 ₽, 3. Гена −400 ₽, 4. Вера −1 500 ₽. Посмотрите: ${historyHref}`)

    // «Победители кварталов и лет»: свёрнуты; раскрыты — новые сверху, год — над своим кварталом, поровну — оба,
    // нынешних квартала и года нет; «Позвать в чат» — за последний законченный квартал
    const winners = async (count: string, right: string[]) => {
      await host.waitIn('.season-winners summary', 'Победители кварталов и лет')
      await host.waitIn('.season-winners summary', count)
      if (await host.eval<boolean>(`document.querySelector('.season-winners').open`)) throw new Error(`История на ${size.width} px: «Победители кварталов и лет» раскрыты сразу`)
      await host.eval(`document.querySelector('.season-winners summary').click()`)
      await host.waitIn('.season-list', right[0])
      const seen = await host.eval<string[]>(`[...document.querySelectorAll('.season-list li')].map((li) => li.innerText.replace(/\\u00a0/g, ' ').replace(/\\s+/g, ' ').trim())`)
      if (JSON.stringify(seen) !== JSON.stringify(right)) throw new Error(`«Победители кварталов и лет» на ${size.width} px: ${JSON.stringify(seen)}`)
    }
    const PAST = ['3-й квартал 2026 — Боря, +1 200 ₽ по 1 пари', '2025 год — Аня, +400 ₽ по 1 пари; Боря, +400 ₽ по 1 пари', '4-й квартал 2025 — Аня, +400 ₽ по 1 пари; Боря, +400 ₽ по 1 пари']
    await winners('кварталов со спорами — 2, лет — 1', PAST)
    await called('.season-winners', `„Поход на Ладогу“, итоги за 3-й квартал 2026: 1. Боря +1 200 ₽, 2. Аня −1 200 ₽. Посмотрите: ${historyHref}`)
    await noScroll('Победители кварталов')
    await tall('Победители кварталов')
    await fit('Победители кварталов')
    await host.shot('122f-pobediteli')
    await narrow('Победители кварталов', '122f-pobediteli')

    // «С моим участием» — только свои
    await host.press('С моим участием')
    await host.waitCount('.history-list .history-row', 4)
    await absent(MAIN, 'Боря первым увидит нерпу', 'История: с моим участием')
    await absent(MAIN, 'Палатки поставим до темноты', 'История: с моим участием')
    await noScroll('История: с моим участием')
    await host.shot('123-istoriya-moi')

    // Из «Истории» — тот же экран пари; «Назад» — снова «История»
    // Строка начинается с «Пари · исход» — нажать ту, где это условие
    await host.eval(`[...document.querySelectorAll('.history-row')].find((r) => r.innerText.includes('Дойдём до маяка за день')).click()`)
    await host.waitText('Утверждено согласием сторон, окончательно')
    await host.press('← Назад')
    await host.waitIn(MAIN, 'Прошедшие события, пари, лоты и выборы')
    const hash = await host.eval<string>('location.hash')
    if (!hash.endsWith('/history')) throw new Error('«Назад» с прошедшего пари привёл не в «Историю»: ' + hash)

    // Прямая ссылка на прошедшее событие — открывается как раньше
    await host.goto(`${roomHref}/event/${cancelled.id}`)
    await host.waitText('отменено — ставки возвращены')

    // Карточка участника (Р-60). Ещё споры: три пари Ани с Борей (одно — на обещание), права Аня; три пула —
    // Аня против Бори, Боря против Ани и оба в плюсе
    const pool = async (condition: string, bets: [string, '1' | '2', number][]) => {
      const closes = clock() + HOUR
      const { event } = await api<{ event: { id: string } }>(server, `${rooms}/events`, room.key, { condition, check: 'Смотрим все вместе', closesAt: closes, expectedAt: closes + HOUR })
      for (const [key, outcome, amount] of bets) await api(server, `${rooms}/events/${event.id}/bets`, key, { outcome, amount })
      return async () => {
        await api(server, `${rooms}/events/${event.id}/propose`, room.key, { outcome: '1' })
        for (const [key] of bets) if (key !== room.key) await api(server, `${rooms}/events/${event.id}/agree`, key, {})
      }
    }
    const between = { to: borya.memberId, guarantor: gena.memberId, check: 'Смотрим вместе' }
    const more = [
      await offer(room.key, borya.key, { ...between, condition: 'Палатку соберу за пять минут', amount: 50000 }),
      await offer(room.key, borya.key, { ...between, condition: 'Рюкзак легче десяти кило', amount: 10000 }),
      await offer(room.key, borya.key, { ...between, condition: 'Боря проспит рассвет', promise: 'мою посуду весь поход', takerPromise: 'варю кофе до конца похода' }),
    ]
    const pools = [
      await pool('Увидим лося', [[room.key, '1', 40000], [borya.key, '2', 40000]]),
      await pool('Рыбы хватит на всех', [[room.key, '2', 30000], [borya.key, '1', 30000]]),
      await pool('Дойдём без карты', [[room.key, '1', 10000], [borya.key, '1', 10000], [vera.key, '2', 20000]]),
    ]
    shift += 3 * HOUR
    for (const id of more) for (const key of [room.key, borya.key]) await mark(id, key, 'author')
    for (const close of pools) await close()

    const CARD = '.member-card'
    // Замер карточки: прокрутки вбок нет, нажимаемое не ниже 44 px, надписи не вылезают
    const cardFits = async (device: Device, where: string) => {
      await device.eval('document.fonts.ready.then(() => true)')
      const bad = await device.eval<string[]>(fits(`${CARD} .room-title, ${CARD} section, ${CARD} section > *, ${CARD} .history-row, ${CARD} .history-row > span`, `${CARD} .fold`))
      const low = await device.eval<string[]>(
        `[...document.querySelectorAll('${CARD} a, ${CARD} button')].filter((b) => b.offsetParent !== null && b.getBoundingClientRect().height < 44).map((b) => 'ниже 44 px: «' + b.innerText + '»')`,
      )
      const scroll = await device.eval<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      if (scroll > 0) bad.push(`прокрутка вбок ${scroll} px`)
      if (bad.length + low.length > 0) throw new Error(`${where}:\n${[...bad, ...low].join('\n')}`)
    }
    const hashEnds = async (device: Device, end: string, where: string) => {
      const at = await device.eval<string>('location.hash')
      if (!at.endsWith(end)) throw new Error(`${where} на ${size.width} px: адрес ${at}, а нужен …${end}`)
    }
    // Имя-ссылка в списке selector: нажать, дождаться карточки
    const openCard = async (device: Device, selector: string, name: string, from: string) => {
      const done = await device.eval<boolean>(`(() => {
        const link = [...document.querySelectorAll(${JSON.stringify(selector)} + ' a.member-link')].find((a) => a.textContent === ${JSON.stringify(name)})
        if (!link || link.getBoundingClientRect().height < 44) return false
        link.click()
        return true
      })()`)
      if (!done) throw new Error(`${from} на ${size.width} px: имя «${name}» — не ссылка не ниже 44 px`)
      await device.waitIn(`${CARD} .room-title`, name)
      await hashEnds(device, `?from=${from}`, 'Карточка участника')
    }

    // «Итоги» → имя друга → счёт
    await host.goto(historyHref)
    await host.waitIn(MAIN, 'Дойдём без карты')
    await tall('История: имена ссылками')
    await fit('История: имена ссылками')
    // Имя-ссылка строку не раздула: выше обычной двухстрочной (сумма и основание) она не стала
    const rowHeight = await host.eval<number>(`Math.max(...[...document.querySelectorAll('.history-totals .lead-row')].map((r) => r.getBoundingClientRect().height))`)
    if (rowHeight > 68) throw new Error(`«Итоги» на ${size.width} px: строка ${rowHeight} px`)
    await host.shot('122h-itogi-imena')
    await openCard(host, '.history-totals', 'Боря', 'history')
    for (const text of [
      'Вы 3 : 2 Боря',
      '5 пари между вами, 1 — на обещание',
      '−900 ₽ — ваш итог по 4 пари',
      'В пулах — вы 1 : 1 Боря',
      'пулы, где один из вас в плюсе, а другой в минусе',
      'Угадал(а) 6 из 10',
      '2 из 3 пулов, 4 из 7 пари',
      '+1 200 ₽',
      'Переплывём залив туда и обратно',
      'За всё время',
    ])
      await host.waitIn(CARD, text)
    if ((await host.eval<number>(`document.querySelectorAll('${CARD} .history-row').length`)) !== 0) throw new Error('Карточка: список пари раскрыт сразу')
    await cardFits(host, `Карточка друга на ${size.width} px`)
    await host.shot('123a-kartochka')
    await host.press('Список пари')
    await host.waitCount(`${CARD} .history-row`, 5)
    const last = await host.eval<string>(`document.querySelector('${CARD} li:last-child .history-row').innerText`)
    if (!last.includes('Переплывём залив')) throw new Error('Карточка: старое пари — не последним: ' + last)
    await cardFits(host, `Карточка друга, список пари на ${size.width} px`)
    await host.shot('123b-kartochka-spisok')
    // Пари из списка открывается; «Назад» с него — в «Историю», как у любого прошедшего
    await host.eval(`document.querySelector('${CARD} .history-row').click()`)
    await host.waitText('окончательно')
    if (!(await host.eval<string>('location.hash')).includes('/offer/')) throw new Error(`Карточка на ${size.width} px: пари из списка не открылось`)
    await host.press('← Назад')
    await host.waitIn(MAIN, 'Прошедшие события, пари, лоты и выборы')
    await openCard(host, '.history-totals', 'Боря', 'history')
    await host.press('← Назад')
    await host.waitIn(MAIN, 'Прошедшие события, пари, лоты и выборы')

    // Своя карточка — без счёта между вами и пулов «против»
    await openCard(host, '.history-totals', 'Аня', 'history')
    await host.waitIn(CARD, 'Угадал(а)')
    await absent(CARD, 'между вами', 'Своя карточка')
    await absent(CARD, 'В пулах', 'Своя карточка')
    await cardFits(host, `Своя карточка на ${size.width} px`)
    await host.shot('123c-kartochka-svoya')

    // «Расчёт» → имя → «Назад» — снова «Расчёт»
    await host.goto(`${roomHref}/settle`)
    await host.waitIn('.settle-all .lead-row', '₽')
    await openCard(host, '.settle-all', 'Боря', 'settle')
    await host.press('← Назад')
    await host.waitText('Участники по итогу')
    await hashEnds(host, '/settle', '«Назад» с карточки')

    // Новичок с именем в 30 знаков: из «Участников» — пустая карточка, «Назад» — снова «Участники»
    const LONG = 'АлександрийКонстантинопольский'
    const long = await join(LONG)
    await host.goto(`${roomHref}/members`)
    await host.waitIn('.room-members .members', LONG)
    await host.shot('123d-uchastniki-imena')
    await openCard(host, '.room-members .members', LONG, 'members')
    for (const text of ['Пари между вами ещё не было', 'Законченных пулов и пари пока нет', 'Выигрышей пока нет']) await host.waitIn(CARD, text)
    await absent(CARD, 'В пулах', 'Пустая карточка')
    await cardFits(host, `Пустая карточка на ${size.width} px`)
    await host.shot('123e-kartochka-pusto')
    await host.press('← Назад')
    await host.waitIn('.room-members .members', LONG)
    await hashEnds(host, '/members', '«Назад» с карточки')

    // Незнакомый номер — «Нет такого участника»; по прямой ссылке «Назад» — в «Историю»
    await host.goto(`${roomHref}/member/net-takogo`)
    await host.waitText('Нет такого участника')
    await host.press('← Назад')
    await host.waitIn(MAIN, 'Прошедшие события, пари, лоты и выборы')
    await hashEnds(host, '/history', '«Назад» по прямой ссылке')

    // Карточка со счётом у длинного имени — и на 320 px
    const against = await offer(room.key, long.key, { condition: 'Проснёмся раньше чаек', check: 'По будильнику', amount: 15000, to: long.memberId, guarantor: gena.memberId })
    const settled = await pool('Чайник закипит первым', [[room.key, '1', 25000], [long.key, '2', 25000]])
    shift += 3 * HOUR
    for (const key of [room.key, long.key]) await mark(against, key, 'taker')
    await settled()
    await host.goto(`${roomHref}/member/${long.memberId}`)
    await host.waitIn(CARD, `Вы 0 : 1 ${LONG}`)
    await host.waitIn(CARD, `В пулах — вы 1 : 0 ${LONG}`)
    await host.press('Список пари')
    await cardFits(host, `Карточка с длинным именем на ${size.width} px`)
    if (size.width < 600) {
      await host.resize({ name: '320', width: 320, height: 700 })
      await cardFits(host, 'Карточка с длинным именем на 320 px')
      await host.shot('123f-kartochka-dlinnoe-imya')
      for (const [href, selector] of [[historyHref, '.history-totals'], [`${roomHref}/members`, '.room-members .members']]) {
        await host.goto(href)
        await host.waitIn(selector, LONG)
        await noScroll(`Имена ссылками, 320 px, ${selector}`)
      }
      await host.resize(size)
    }

    // У друга — тот же счёт наоборот, деньги с другим знаком
    const friend = await Device.open(cdp, size, 'Боря')
    const { token: friendToken } = await api<{ token: string }>(server, `${rooms}/device`, room.key, { member: borya.memberId })
    await friend.goto(`${SITE}#/device/${room.roomId}/${friendToken}?server=${encodeURIComponent(server.url)}`)
    await friend.press('Открыть комнату здесь')
    await friend.waitText('Участники')
    await friend.goto(`${roomHref}/member/${room.memberId}`)
    for (const text of ['Вы 2 : 3 Аня', '+900 ₽ — ваш итог по 4 пари', 'В пулах — вы 1 : 1 Аня']) await friend.waitIn(CARD, text)

    // Январь 2027 (Р-62): год и квартал кончились разом — 2026 год над своими кварталами; сообщение — про год,
    // четвёртый квартал — строкой; ссылка из сообщения у друга открывает «Историю»
    shift = Date.UTC(2027, 0, 15, 9) - Date.now()
    await host.goto(historyHref)
    await winners('кварталов со спорами — 3, лет — 2', ['2026 год — Боря, +1 100 ₽ по 8 событиям и пари', '4-й квартал 2026 — Аня, +1 500 ₽ по 9 событиям и пари', ...PAST])
    const message = await calledIn('.season-winners')
    const link = message.split(' ').pop() ?? ''
    if (!message.startsWith('„Поход на Ладогу“, итоги за 2026 год: 1. Боря ') || !message.includes('. Лучший в 4-м квартале — Аня. Посмотрите: ') || link !== historyHref)
      throw new Error(`История на ${size.width} px, январь: сообщение «${message}»`)
    await noScroll('История: январь')
    await tall('История: январь')
    await fit('История: январь')
    await host.shot('122j-pobediteli-goda')
    if (size.width < 600) {
      await host.resize({ name: '320', width: 320, height: 700 })
      await noScroll('История: январь (320 px)')
      await fit('История: январь (320 px)')
      await host.shot('122j-pobediteli-goda')
      await host.resize(size)
    }
    await friend.goto(link)
    await friend.waitIn(MAIN, 'История — Поход на Ладогу')
    await friend.waitIn('.season-winners summary', 'лет — 2')
  } finally {
    await server.close()
  }
}
