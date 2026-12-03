import { describe, expect, it, vi } from 'vitest'

import { OverlayShortcuts } from './overlay-shortcuts'

function setup() {
  const reserved = new Map<string, () => void>()
  const run = vi.fn()
  const bindings = new OverlayShortcuts(
    {
      register(key, fn) {
        if (reserved.has(key)) return false
        reserved.set(key, fn)
        return true
      },
      unregister(key) {
        reserved.delete(key)
      }
    },
    run
  )
  return { reserved, run, bindings }
}

describe('overlay shortcuts', () => {
  it('keeps an existing key usable when a new key is occupied and never releases the external key', () => {
    const { bindings, reserved, run } = setup()
    reserved.set('Ctrl+Shift+F7', () => {})
    bindings.open(null)
    expect(bindings.change('hide', 'Ctrl+Shift+F7')).toBe(false)
    expect(bindings.message).toContain('注册')
    reserved.get('Ctrl+Shift+F9')!()
    expect(run).toHaveBeenCalledWith('hide')
    expect(bindings.change('hide', bindings.keys.edit)).toBe(false)
    expect(bindings.change('hide', 'Ctrl+Shift+F8')).toBe(true)
    expect(reserved.has('Ctrl+Shift+F9')).toBe(false)
    bindings.close()
    expect([...reserved.keys()]).toEqual(['Ctrl+Shift+F7'])
  })

  it('restores valid preferences, reports initially unavailable keys and allows retry', () => {
    const { bindings, reserved } = setup()
    reserved.set('Ctrl+Shift+F8', () => {})
    bindings.open({ hide: 'Ctrl+Shift+F8', edit: 'Ctrl+Shift+F10' })
    expect(bindings.registered).toEqual({ hide: false, edit: true })
    expect(bindings.message).toContain('Ctrl+Shift+F8')
    reserved.delete('Ctrl+Shift+F8')
    expect(bindings.change('hide', 'Ctrl+Shift+F8')).toBe(true)
    expect(bindings.registered.hide).toBe(true)
  })

  it('handles a missed system notification once and merges either delivery order with key repeat', () => {
    const { bindings, reserved, run } = setup()
    bindings.open(null)
    const system = reserved.get(bindings.keys.hide)!
    bindings.gameKey('hide', true)
    system()
    system()
    expect(run).toHaveBeenCalledTimes(1)
    bindings.gameKey('hide', false)
    system()
    bindings.gameKey('hide', true)
    expect(run).toHaveBeenCalledTimes(2)
    bindings.gameKey('hide', false)
    bindings.gameKey('hide', true)
    expect(run).toHaveBeenCalledTimes(3)
    bindings.gameKey('hide', false)
    system()
    expect(run).toHaveBeenCalledTimes(3)
  })
})
