import { describe, expect, it, vi } from 'vitest'
import type { Box } from '../core/geometry'
import { BoxStore } from './store'

const box = (id: string): Box => ({ id, x: 0, y: 0, w: 0.1, h: 0.1, source: 'manual' })

describe('BoxStore', () => {
  it('adds, removes and undoes in order', () => {
    const store = new BoxStore()
    const listener = vi.fn()
    store.subscribe(listener)

    store.add(0, box('a'))
    store.add(0, box('b'))
    store.add(1, box('c'))
    expect(store.count()).toBe(3)

    store.remove(0, 'a')
    expect(store.get(0).map((b) => b.id)).toEqual(['b'])

    store.undo()
    expect(store.get(0).map((b) => b.id)).toEqual(['a', 'b'])
    store.clear()
    expect(store.count()).toBe(0)
    store.undo()
    expect(store.count()).toBe(3)
    expect(listener).toHaveBeenCalledTimes(7)
  })

  it('ignores empty adds and undo with no history', () => {
    const store = new BoxStore()
    store.add(0)
    store.undo()
    expect(store.canUndo()).toBe(false)
  })
})
