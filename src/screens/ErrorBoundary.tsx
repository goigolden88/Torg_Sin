// Перехват ошибки отрисовки: экран упал (например, старая копия на устройстве не того вида) —
// вместо белой страницы «Что-то пошло не так», «Обновить» и «Сообщить». Свой компонент, без зависимостей
// (Р-12): у React перехват есть только в классе. Сменился адрес (resetKey) — пробуем снова.
// «Сообщить» (#203) раскрывает форму отзыва под карточкой на месте — смена адреса сбросила бы перехват
// и текст ошибки; вид — «Ошибка», в сведениях — текст ошибки и адрес упавшего экрана (без «?…»)
import { Component, type ErrorInfo, type ReactNode } from 'react'
import { FeedbackForm } from './FeedbackForm'
import { screenOf } from './feedbackParts'

type Props = { resetKey: string; children: ReactNode }
type State = { failed: boolean; error: string; screen: string; report: boolean }

const CLEAR: State = { failed: false, error: '', screen: '', report: false }

export class ErrorBoundary extends Component<Props, State> {
  state: State = CLEAR

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { failed: true, error: String(error), screen: screenOf(location.hash) }
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Экран упал', error, info.componentStack)
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState(CLEAR)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    return (
      <div className="screen crash-screen">
        <div className="card crash" role="alert">
          <h2>Что-то пошло не так</h2>
          <p className="hint">Экран не открылся. Обновите страницу — данные на устройстве не пропадут.</p>
          <div className="row">
            <button className="button" type="button" onClick={() => location.reload()}>
              Обновить
            </button>
            <button className="button secondary" type="button" aria-expanded={this.state.report} onClick={() => this.setState({ report: true })}>
              Сообщить
            </button>
          </div>
        </div>
        {this.state.report && <FeedbackForm start="bug" screen={this.state.screen} error={this.state.error} />}
      </div>
    )
  }
}
