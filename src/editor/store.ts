import type { Box } from '../core/geometry'

/** Redaction boxes per page, with undo. Every change goes through `commit`. */
export class BoxStore {
  private boxes = new Map<number, Box[]>()
  private history: Map<number, Box[]>[] = []
  private listeners = new Set<() => void>()

  get(page: number): Box[] {
    return this.boxes.get(page) ?? []
  }

  all(): Map<number, Box[]> {
    return this.boxes
  }

  count(): number {
    let n = 0
    for (const list of this.boxes.values()) n += list.length
    return n
  }

  add(page: number, ...boxes: Box[]) {
    if (boxes.length === 0) return
    this.commit(() => this.boxes.set(page, [...this.get(page), ...boxes]))
  }

  remove(page: number, id: string) {
    this.commit(() => this.boxes.set(page, this.get(page).filter((b) => b.id !== id)))
  }

  clear() {
    if (this.count() > 0) this.commit(() => this.boxes.clear())
  }

  reset() {
    this.boxes = new Map()
    this.history = []
    this.emit()
  }

  canUndo(): boolean {
    return this.history.length > 0
  }

  undo() {
    const previous = this.history.pop()
    if (!previous) return
    this.boxes = previous
    this.emit()
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private commit(change: () => void) {
    this.history.push(new Map([...this.boxes].map(([k, v]) => [k, [...v]])))
    if (this.history.length > 100) this.history.shift()
    change()
    this.emit()
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }
}
