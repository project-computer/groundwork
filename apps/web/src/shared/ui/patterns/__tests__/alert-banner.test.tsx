import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { AlertBanner } from '../alert-banner'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('AlertBanner', () => {
  it('renders a warning message with the shared alert classes and dismisses on click', () => {
    const onDismiss = vi.fn()
    act(() => {
      root.render(
        <AlertBanner tone="warning" className="mt-3 mx-6" onDismiss={onDismiss} dismissLabel="Close">
          Stock floor reached
        </AlertBanner>,
      )
    })
    const alert = document.querySelector<HTMLElement>('[role="alert"]')!
    expect(alert.className).toBe('flex items-start gap-2.5 mt-3 mx-6 px-3.5 py-2.5 border border-warning/50 rounded-xl bg-warning/10 text-foreground')
    expect(alert.textContent).toContain('Stock floor reached')
    expect(alert.querySelector('span')?.className).toBe('inline-flex mt-0.5 text-warning')
    const button = alert.querySelector('button')!
    expect(button.getAttribute('aria-label')).toBe('Close')
    expect(button.className).toBe('icon-button ml-auto')
    act(() => button.click())
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('renders a destructive alert with a bold title and detail line', () => {
    act(() => {
      root.render(
        <AlertBanner tone="destructive" title="Changes are not being saved" onDismiss={() => {}} dismissLabel="Dismiss">
          Disk full
        </AlertBanner>,
      )
    })
    const alert = document.querySelector<HTMLElement>('[role="alert"]')!
    expect(alert.className).toBe('flex items-start gap-2.5 px-3.5 py-2.5 border border-destructive/50 rounded-xl bg-destructive/10 text-foreground')
    expect(alert.querySelector('span')?.className).toBe('inline-flex mt-0.5 text-destructive')
    expect(alert.querySelector('strong')?.className).toBe('block text-[13px] font-bold')
    expect(alert.querySelector('strong')?.textContent).toBe('Changes are not being saved')
    expect(alert.querySelector('strong + span')?.className).toBe('text-xs text-muted-foreground')
    expect(alert.querySelector('strong + span')?.textContent).toBe('Disk full')
  })
})
