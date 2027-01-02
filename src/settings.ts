// Настройки устройства (не данные комнат): адрес сервера, пароль компании, свёрнутое меню,
// закрытая заметка «экран „Домой“», прочитанное в «Что нового», черновики отзыва и «Нового спора» — в localStorage, не в IndexedDB
import { DEFAULT_SERVER, normalizeServer } from './rules/address'

const SERVER_KEY = 'torgsin.server'
const PASSWORD_KEY = 'torgsin.password'
const NAV_KEY = 'torgsin.navCollapsed'
const HOME_NOTE_KEY = 'torgsin.homeNoteClosed'
const NEWS_KEY = 'torgsin.newsSeen'
const FEEDBACK_DRAFT_KEY = 'torgsin.feedbackDraft'
const CRASH_DRAFT_KEY = 'torgsin.feedbackDraftCrash'
const DISPUTE_DRAFT_KEY = 'torgsin.disputeDraft' // .<комната>.<вид>

// Черновик отзыва (#219, Р-61) — строкой, разбор — screens/feedbackParts.ts (parseDraft). Один на форму из
// «Настроек» и «Справки», у формы на экране сбоя (crash) — свой. Нет или не читается — null
export function getFeedbackDraft(crash: boolean): string | null {
  try {
    return localStorage.getItem(crash ? CRASH_DRAFT_KEY : FEEDBACK_DRAFT_KEY)
  } catch {
    return null
  }
}

// null — стереть
export function setFeedbackDraft(crash: boolean, raw: string | null): void {
  const key = crash ? CRASH_DRAFT_KEY : FEEDBACK_DRAFT_KEY
  try {
    if (raw === null) localStorage.removeItem(key)
    else localStorage.setItem(key, raw)
  } catch {
    // localStorage недоступен (частный режим) — набранное живёт, пока открыта форма
  }
}

// Черновик «Нового спора» (Р-69) — строкой, разбор — screens/draftParts.ts (parseDispute). У каждой комнаты и
// каждого вида спора — свой. Нет или не читается — null
export function getDisputeDraft(roomId: string, kind: string): string | null {
  try {
    return localStorage.getItem(`${DISPUTE_DRAFT_KEY}.${roomId}.${kind}`)
  } catch {
    return null
  }
}

// null — стереть
export function setDisputeDraft(roomId: string, kind: string, raw: string | null): void {
  const key = `${DISPUTE_DRAFT_KEY}.${roomId}.${kind}`
  try {
    if (raw === null) localStorage.removeItem(key)
    else localStorage.setItem(key, raw)
  } catch {
    // localStorage недоступен (частный режим) — набранное живёт, пока открыта форма
  }
}

// «Что нового» (#175): последняя прочитанная запись списка изменений (её id). null — ключа нет;
// undefined — localStorage не читается (частный режим): тогда отметки «новое» нет вовсе, а не каждый запуск
export function getNewsSeen(): number | null | undefined {
  try {
    const raw = localStorage.getItem(NEWS_KEY)
    if (raw === null) return null
    const id = Number(raw)
    return Number.isInteger(id) && id >= 0 ? id : null
  } catch {
    return undefined
  }
}

export function setNewsSeen(id: number): void {
  try {
    localStorage.setItem(NEWS_KEY, String(id))
  } catch {
    // localStorage недоступен — прочитанное не запомнится, отметки и так нет (getNewsSeen)
  }
}

// Заметку «iPhone хранит комнату отдельно от экрана „Домой“» закрыли на этом устройстве — во
// всех комнатах сразу
export function getHomeNoteClosed(): boolean {
  try {
    return localStorage.getItem(HOME_NOTE_KEY) === '1'
  } catch {
    return false
  }
}

export function setHomeNoteClosed(): void {
  try {
    localStorage.setItem(HOME_NOTE_KEY, '1')
  } catch {
    // localStorage недоступен (частный режим) — заметка закроется до перезагрузки страницы
  }
}

// Меню слева на компьютере свёрнуто до значков; по умолчанию — развёрнуто
export function getNavCollapsed(): boolean {
  try {
    return localStorage.getItem(NAV_KEY) === '1'
  } catch {
    return false
  }
}

export function setNavCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) localStorage.setItem(NAV_KEY, '1')
    else localStorage.removeItem(NAV_KEY)
  } catch {
    // localStorage недоступен (частный режим) — положение меню просто не запомнится
  }
}

// Пароль компании, которым на этом устройстве уже создали комнату; нет — пусто
export function getPassword(): string {
  try {
    return localStorage.getItem(PASSWORD_KEY) ?? ''
  } catch {
    return ''
  }
}

// Запомнить (после удачного создания комнаты); пусто — стереть
export function setPassword(password: string): void {
  try {
    if (password) localStorage.setItem(PASSWORD_KEY, password)
    else localStorage.removeItem(PASSWORD_KEY)
  } catch {
    // localStorage недоступен (частный режим) — пароль просто не запомнится
  }
}

export function getServer(): string {
  try {
    return normalizeServer(localStorage.getItem(SERVER_KEY) ?? '') ?? DEFAULT_SERVER
  } catch {
    return DEFAULT_SERVER
  }
}

// Пустое или адрес по умолчанию — забыть своё; не адрес — false
export function setServer(input: string): boolean {
  if (!input.trim()) {
    localStorage.removeItem(SERVER_KEY)
    return true
  }
  const server = normalizeServer(input)
  if (!server) return false
  if (server === DEFAULT_SERVER) localStorage.removeItem(SERVER_KEY)
  else localStorage.setItem(SERVER_KEY, server)
  return true
}
