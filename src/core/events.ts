type Listener<Args extends unknown[]> = (...args: Args) => void

export class TypedEventEmitter<EventMap extends { [K in keyof EventMap]: (...args: never[]) => void }> {
  private readonly listeners = new Map<keyof EventMap, Set<Listener<unknown[]>>>()

  on<K extends keyof EventMap>(event: K, listener: EventMap[K]): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener as unknown as Listener<unknown[]>)
    return () => {
      set?.delete(listener as unknown as Listener<unknown[]>)
      if (set && set.size === 0) {
        this.listeners.delete(event)
      }
    }
  }

  emit<K extends keyof EventMap>(event: K, ...args: Parameters<EventMap[K]>): void {
    const set = this.listeners.get(event)
    if (!set || set.size === 0) return
    for (const listener of [...set]) {
      listener(...args)
    }
  }

  clear(): void {
    this.listeners.clear()
  }
}
