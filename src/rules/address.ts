// Адрес сервера комнат (Р-02): по умолчанию — свой Worker; другой — в «Настройках»
// или в ссылке комнаты. Сервер переехал (Р-68) — правка двух строк: новый DEFAULT_SERVER, старый — в
// FORMER_SERVERS; порядок переезда — docs/Резерв сервера.md
export const DEFAULT_SERVER = 'https://torg-sin.goigolden88.workers.dev'

// Прежние адреса сайта: каждый всюду значит нынешний DEFAULT_SERVER — у комнаты, заявки, ссылки и в
// «Настройках»; запросов на них нет. Из списка не убирают: на чьём-то телефоне адрес ещё записан
export const FORMER_SERVERS: readonly string[] = []

// Приводит введённое к виду «https://хост[/путь]» без слэша в конце; не адрес — null.
// http — только для своего компьютера (localhost, 127.0.0.1): иначе браузер сайта на https его не пустит
function plainServer(input: string): string | null {
  let text = input.trim()
  if (!text) return null
  if (!/^[a-z]+:\/\//i.test(text)) text = 'https://' + text
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null
  if (!url.hostname.includes('.') && !local) return null
  if (url.search || url.hash || url.username || url.password) return null
  return (url.origin + url.pathname).replace(/\/+$/, '')
}

// Адрес — из прежних адресов сайта (со слэшем в конце и без)
export function isFormerServer(server: string): boolean {
  const plain = plainServer(server)
  return plain !== null && FORMER_SERVERS.some((former) => plainServer(former) === plain)
}

// Куда идти за записанным адресом: прежний — нынешний DEFAULT_SERVER, любой другой — как записан
export function currentServer(server: string): string {
  return isFormerServer(server) ? DEFAULT_SERVER : server
}

// Введённый адрес или адрес из ссылки: приведён к одному виду, прежний — нынешний; не адрес — null
export function normalizeServer(input: string): string | null {
  const plain = plainServer(input)
  return plain && currentServer(plain)
}

export function healthUrl(server: string): string {
  return server + '/health'
}
