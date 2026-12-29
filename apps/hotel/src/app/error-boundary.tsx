import { Component, type ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { Button } from '@/shared/ui/button'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * Keeps a render crash from blanking the whole back office. Records live on
 * the hotel API, so the recovery options are a retry and a reload.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: unknown) {
    console.error('back-office render crash', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div
        className="flex min-h-[60vh] flex-col items-center justify-center gap-2.5 p-8 text-center"
        role="alert"
      >
        <strong className="text-[17px]">{i18n._(msg`The workspace could not be displayed`)}</strong>
        <span className="font-mono text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
          {this.state.error.message}
        </span>
        <span className="text-[13px] text-muted-foreground">
          {i18n._(msg`Your hotel records are stored on the API server — nothing was lost.`)}
        </span>
        <div className="mt-2 flex gap-2.5">
          <Button type="button" onClick={() => this.setState({ error: null })}>
            {i18n._(msg`Try again`)}
          </Button>
          <Button type="button" variant="outline" onClick={() => window.location.reload()}>
            {i18n._(msg`Reload the app`)}
          </Button>
        </div>
      </div>
    )
  }
}
