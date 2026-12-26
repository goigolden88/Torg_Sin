// Для тестов переезда сервера (Р-68): подменить список прежних адресов — в коде он обычно пуст.
// Без адресов — пустой список. Вернуть как было — restoreFormerServers в afterEach
import { FORMER_SERVERS } from './address'

const list = FORMER_SERVERS as string[]
const own = [...list]

export function setFormerServers(...servers: string[]): void {
  list.splice(0, list.length, ...servers)
}

export function restoreFormerServers(): void {
  setFormerServers(...own)
}
