// Лента споров комнаты (Р-50, #169): чипы фильтров «Все · Ждут вас · Пул · Пари · Лот · Выбор» с числами и
// карточки (feedParts). Карточка: вид и шаг, условие, крупное главное число, строка основания, ваша
// позиция, действия — ссылки на экран спора (ставка, «Принять», «Перебить», голос — там, с подтверждением).
// «Ждут вас» — рамкой «предупреждение» и строкой дела. Окончательные — приглушённые, внизу. compact — лента
// рядом с открытым спором на компьютере (одна колонка, открытый отмечен — current)
import { useState } from 'react'
import type { SavedRoom } from '../store/db'
import { emptyText, FEED_FILTERS, feedCards, feedCounts, filterFeed, type FeedCard, type FeedFilter } from './feedParts'
import { useServerNow, type Clock } from './useRoom'

export function RoomFeed({ room, clock, current, compact = false }: { room: SavedRoom; clock: Clock | null; current?: string; compact?: boolean }) {
  const [filter, setFilter] = useState<FeedFilter>('all')
  const now = useServerNow(clock)
  const cards = feedCards(room, now)
  const counts = feedCounts(cards)
  const shown = filterFeed(cards, filter)

  return (
    <section className={'dispute-feed' + (compact ? ' compact' : '')} aria-label="Споры">
      <div className="feed-chips" role="group" aria-label="Фильтр споров">
        {FEED_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={'feed-chip' + (f.key === 'waiting' && counts.waiting > 0 ? ' hot' : '')}
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
          >
            {f.label} <span className="feed-count">{counts[f.key]}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="empty">{emptyText(filter, cards.length)}</p>
      ) : (
        <ul className="feed-list">
          {shown.map((c) => (
            <li key={c.kind + '/' + c.id}>
              <Card card={c} current={c.href === current} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Card({ card, current }: { card: FeedCard; current: boolean }) {
  const cls = 'feed-card' + (card.waiting !== null ? ' is-waiting' : '') + (card.final ? ' is-final' : '') + (current ? ' is-current' : '')
  return (
    <article className={cls} aria-label={card.title}>
      {/* Условие — первым в разметке (так его читает чтец экрана и находит поиск по тексту), шаг над ним
          ставит CSS (order) */}
      <a className="feed-open" href={card.href} aria-current={current ? 'page' : undefined}>
        <span className="feed-main">
          <span className="feed-title">{card.title}</span>
          {card.big && (
            <span className="feed-big">
              <span className={'feed-number ' + card.big.tone}>{card.big.value}</span>
              <span className="feed-label">{card.big.label}</span>
            </span>
          )}
        </span>
        <span className="feed-step">{card.step}</span>
        {card.waiting &&<span className="feed-waiting">Ждёт вас: {card.waiting}</span>}
        {card.basis && <span className="hint">{card.basis}</span>}
        {card.mine && <span className="feed-mine">{card.mine}</span>}
        {card.flag && <span className="subject-flag">{card.flag}</span>}
      </a>
      {card.actions.length > 0 && (
        <div className="feed-actions">
          {card.actions.map((a) => (
            <a key={a.label + a.href} className={'button feed-action' + (a.tone === 'main' ? '' : ' ' + a.tone)} href={a.href}>
              {a.label}
            </a>
          ))}
        </div>
      )}
    </article>
  )
}
