// Оболочка: шапка телефона, меню и экран (Р-10, Р-50, #167). До 1024 px — шапка (☰, название экрана,
// «+») и меню, выезжающее поверх; от 1024 — меню колонкой слева, шапки нет. Раскладку меняет только CSS
// (styles.css), разметка одна
import { useCallback, useEffect, useState } from 'react'
import { parseDeviceLink, parseInviteLink } from './rules/link'
import type { SavedRoom } from './store/db'
import { newDisputeRoute } from './screens/disputeParts'
import { ErrorBoundary } from './screens/ErrorBoundary'
import { FeedbackScreen } from './screens/FeedbackForm'
import { HelpScreen } from './screens/HelpScreen'
import { Menu, type MenuPlace } from './screens/Menu'
import { NewsScreen } from './screens/NewsScreen'
import { openRoomId, Rooms, type RoomsView } from './screens/Rooms'
import { Settings } from './screens/Settings'
import { useNews } from './screens/useNews'
import { useSavedRooms } from './screens/useSavedRooms'
import { cardFrom } from './screens/versusParts'
import { getNavCollapsed, setNavCollapsed } from './settings'

type Route =
  | { tab: 'settings' }
  | { tab: 'help'; section: string | null }
  | { tab: 'news' }
  | { tab: 'feedback'; from: string | null }
  | { tab: 'rooms'; view: RoomsView }

const BAD_INVITE = 'Ссылка недействительна — попросите новую у ведущего'
const BAD_DEVICE = 'Ссылка для другого устройства недействительна — попросите новую'

// Хеш-роутинг: GitHub Pages отдаёт один index.html на любой адрес.
// #/ — список, #/new — создать комнату, #/paste — «Вставить ссылку», #/room/<номер> — открытая комната (лента),
// #/room/<номер>/members — её вкладка «Участники», #/settings; #/help и #/help/<раздел> — «Справка»,
// #/news — «Что нового» (#175); #/feedback — «Сообщить об ошибке или идее» из «Настроек»,
// #/feedback/help/<раздел> — оттуда же из раздела «Справки» (#203);
// #/room/<номер>/new — «Новый спор» (вид — переключателем; старые …/event/new, …/offer/new, …/lot/new,
// …/choice/new открывают его с нужным видом);
// #/room/<номер>/event/<номер события> — событие, #/room/<номер>/offer/<номер пари> — пари,
// #/room/<номер>/lot/<номер лота> — лот, #/room/<номер>/choice/<номер выбора> — выбор;
// #/room/<номер>/settle — «Расчёт»; #/room/<номер>/history — «История»;
// #/room/<номер>/member/<участник>[?from=…] — карточка участника (Р-60); #/join/<номер>/<токен>[?server=…] — ссылка-приглашение, #/device/<номер>/<токен>[?server=…] —
// ссылка для другого устройства (src/rules/link.ts)
function routeFromHash(): Route {
  const hash = location.hash
  if (hash === '#/settings') return { tab: 'settings' }
  if (hash === '#/news') return { tab: 'news' }
  if (hash === '#/help') return { tab: 'help', section: null }
  const help = /^#\/help\/([^/?]+)$/.exec(hash)
  if (help) return { tab: 'help', section: decodeURIComponent(help[1]) }
  if (hash === '#/feedback') return { tab: 'feedback', from: null }
  const feedback = /^#\/feedback\/help\/([^/?]+)$/.exec(hash)
  if (feedback) return { tab: 'feedback', from: decodeURIComponent(feedback[1]) }
  if (hash === '#/new') return { tab: 'rooms', view: { kind: 'new' } }
  if (hash === '#/paste') return { tab: 'rooms', view: { kind: 'paste' } }
  if (hash.startsWith('#/join/')) {
    const link = parseInviteLink(hash)
    return { tab: 'rooms', view: link ? { kind: 'join', link } : { kind: 'bad-link', text: BAD_INVITE } }
  }
  if (hash.startsWith('#/device/')) {
    const link = parseDeviceLink(hash)
    return { tab: 'rooms', view: link ? { kind: 'device', link } : { kind: 'bad-link', text: BAD_DEVICE } }
  }
  const room = /^#\/room\/([^/?]+)$/.exec(hash)
  if (room) return { tab: 'rooms', view: { kind: 'room', id: decodeURIComponent(room[1]) } }
  // #/room/<номер>/members — вкладка «Участники» (#169)
  const members = /^#\/room\/([^/?]+)\/members$/.exec(hash)
  if (members) return { tab: 'rooms', view: { kind: 'room', id: decodeURIComponent(members[1]), tab: 'members' } }
  // #/room/<номер>/settle — «Расчёт» (в комнате на очки — «Таблица очков»)
  const settle = /^#\/room\/([^/?]+)\/settle$/.exec(hash)
  if (settle) return { tab: 'rooms', view: { kind: 'settle', id: decodeURIComponent(settle[1]) } }
  // #/room/<номер>/history — «История»: прошедшие события и пари, итоги участников
  const history = /^#\/room\/([^/?]+)\/history$/.exec(hash)
  if (history) return { tab: 'rooms', view: { kind: 'history', id: decodeURIComponent(history[1]) } }
  // #/room/<номер>/member/<участник> — карточка участника (Р-60); ?from= — откуда открыли, туда ведёт «Назад»
  const member = /^#\/room\/([^/?]+)\/member\/([^/?]+)(?:\?from=([^&]*))?$/.exec(hash)
  if (member) return { tab: 'rooms', view: { kind: 'member', id: decodeURIComponent(member[1]), member: decodeURIComponent(member[2]), from: cardFrom(member[3]) } }
  // «Новый спор» (#172): #/room/<номер>/new и старые адреса видов …/event|offer|lot|choice/new[?repeat=…] —
  // одна форма, вид — по адресу (disputeParts)
  const fresh = newDisputeRoute(hash)
  if (fresh) return { tab: 'rooms', view: { kind: 'new-dispute', ...fresh } }
  // #/room/<номер>/event/<номер события> — событие;
  // ?side=<исход> — «Да / Нет» с карточки ленты (#169): в ставке выбран этот исход
  const event = /^#\/room\/([^/?]+)\/event\/([^/?]+)(?:\?side=([^/?&]+))?$/.exec(hash)
  if (event) {
    const id = decodeURIComponent(event[1])
    return { tab: 'rooms', view: { kind: 'event', id, event: decodeURIComponent(event[2]), ...(event[3] && { side: decodeURIComponent(event[3]) }) } }
  }
  // #/room/<номер>/offer/<номер пари> — пари
  const offer = /^#\/room\/([^/?]+)\/offer\/([^/?]+)$/.exec(hash)
  if (offer) return { tab: 'rooms', view: { kind: 'offer', id: decodeURIComponent(offer[1]), offer: decodeURIComponent(offer[2]) } }
  // #/room/<номер>/lot/<номер лота> — лот (Р-38)
  const lot = /^#\/room\/([^/?]+)\/lot\/([^/?]+)$/.exec(hash)
  if (lot) return { tab: 'rooms', view: { kind: 'lot', id: decodeURIComponent(lot[1]), lot: decodeURIComponent(lot[2]) } }
  // #/room/<номер>/choice/<номер выбора> — выбор (Р-39)
  const choice = /^#\/room\/([^/?]+)\/choice\/([^/?]+)$/.exec(hash)
  if (choice) return { tab: 'rooms', view: { kind: 'choice', id: decodeURIComponent(choice[1]), choice: decodeURIComponent(choice[2]) } }
  return { tab: 'rooms', view: { kind: 'list' } }
}

// Пункт меню, который выделен на этом адресе
function placeOf(route: Route): MenuPlace {
  // Форма отзыва — из «Настроек» → «О приложении»: выделены «Настройки»
  if (route.tab === 'feedback') return 'settings'
  if (route.tab !== 'rooms') return route.tab
  const { view } = route
  if (view.kind === 'list') return 'summary'
  if (view.kind === 'new') return 'new'
  if (view.kind === 'paste') return 'paste'
  const room = openRoomId(view)
  return room ? { room } : null
}

// Название экрана в шапке телефона: в комнате и её экранах — название комнаты
function titleOf(route: Route, rooms: SavedRoom[] | null): string {
  if (route.tab === 'settings') return 'Настройки'
  if (route.tab === 'help') return 'Справка'
  if (route.tab === 'news') return 'Что нового'
  if (route.tab === 'feedback') return 'Отзыв'
  const { view } = route
  // Главный экран: «Сводка» над «Моими комнатами» (#168); комнат нет — «Сводки» нет, только список
  if (view.kind === 'list') return rooms && rooms.length > 0 ? 'Сводка' : 'Мои комнаты'
  if (view.kind === 'new') return 'Новая комната'
  if (view.kind === 'paste') return 'Вставить ссылку'
  if (view.kind === 'join' || view.kind === 'device' || view.kind === 'bad-link') return 'Вход в комнату'
  const id = openRoomId(view)
  const name = rooms?.find((r) => r.id === id)?.name
  return typeof name === 'string' && name ? name : 'Комната'
}

export function App() {
  const [route, setRoute] = useState<Route>(routeFromHash)
  // Меню на телефоне: выехало или нет; любой переход его закрывает
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    const onHash = () => {
      setRoute(routeFromHash())
      setMenuOpen(false)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const closeMenu = useCallback(() => setMenuOpen(false), [])

  // Комнаты устройства — одни для меню и «Моих комнат»; перечитываются при смене раздела, как раньше
  // при каждом входе в «Мои комнаты»
  const saved = useSavedRooms(route.tab)
  // «Что нового»: точка у пункта меню и в «Настройках», пока экран не открыт (#175)
  const news = useNews(saved.rooms, route.tab === 'news')

  // Меню слева сворачивается до значков — только на компьютере (кнопку и свёрнутый вид
  // показывает CSS от 1024 px); положение — настройка устройства
  const [collapsed, setCollapsed] = useState(getNavCollapsed)
  const toggleNav = () => {
    setNavCollapsed(!collapsed)
    setCollapsed(!collapsed)
  }

  const title = titleOf(route, saved.rooms)
  return (
    <div className={'app' + (collapsed ? ' nav-collapsed' : '') + (menuOpen ? ' menu-open' : '')}>
      <header className="topbar">
        <button
          className="topbar-button"
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label="Меню"
          aria-expanded={menuOpen}
          aria-controls="menu"
          title="Меню"
        >
          <span aria-hidden="true">☰</span>
        </button>
        <span className="topbar-title">{title}</span>
        <a className="topbar-button" href="#/new" aria-label="Новая комната" title="Новая комната">
          <span aria-hidden="true">+</span>
        </a>
      </header>
      {/* Затемнение под выехавшим меню: нажатие мимо меню его закрывает */}
      <div className="menu-shade" aria-hidden="true" onClick={closeMenu} />
      <Menu rooms={saved.rooms} place={placeOf(route)} open={menuOpen} collapsed={collapsed} fresh={news.fresh} onClose={closeMenu} onToggle={toggleNav} />
      <main className="main">
        {/* Экран упал — меню на месте, вместо экрана «Что-то пошло не так»; другой адрес — снова экран */}
        <ErrorBoundary resetKey={location.hash}>
          {route.tab === 'rooms' ? (
            <Rooms view={route.view} saved={saved} />
          ) : route.tab === 'help' ? (
            <HelpScreen section={route.section} />
          ) : route.tab === 'news' ? (
            <NewsScreen marked={news.marked} />
          ) : route.tab === 'feedback' ? (
            <FeedbackScreen from={route.from} />
          ) : (
            <Settings rooms={saved.rooms} fresh={news.fresh} />
          )}
        </ErrorBoundary>
      </main>
    </div>
  )
}
