import { Component, lazy, type ReactNode } from 'react'

export const preloadRackScene = () => import('./RackScene')
export const RackScene = lazy(preloadRackScene)

export class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onError() }
  render() { return this.state.failed ? null : this.props.children }
}
