import type { AnnotationPersistenceAdapter, TextAnnotation } from '../types'

export function createMemoryPersistenceAdapter(
  initialData: Record<string, TextAnnotation[]> = {},
): AnnotationPersistenceAdapter {
  const store = new Map<string, TextAnnotation[]>()
  for (const [passageId, items] of Object.entries(initialData)) {
    store.set(
      passageId,
      items.map((item) => ({ ...item })),
    )
  }

  return {
    load(passageId) {
      return (store.get(passageId) ?? []).map((item) => ({ ...item }))
    },
    save(passageId, annotations) {
      store.set(
        passageId,
        annotations.map((item) => ({ ...item })),
      )
    },
  }
}

export function createLocalStoragePersistenceAdapter(
  keyPrefix = 'tse:annotations:',
): AnnotationPersistenceAdapter {
  const getStorage = (): Storage | null => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage
      }
    } catch {
      return null
    }
    return null
  }

  return {
    load(passageId) {
      const storage = getStorage()
      if (!storage) return []
      try {
        const raw = storage.getItem(`${keyPrefix}${passageId}`)
        if (!raw) return []
        const parsed = JSON.parse(raw)
        if (!Array.isArray(parsed)) return []
        return parsed.filter(
          (item): item is TextAnnotation =>
            typeof item === 'object' &&
            item !== null &&
            typeof item.id === 'string' &&
            typeof item.startOffset === 'number' &&
            typeof item.endOffset === 'number',
        )
      } catch {
        return []
      }
    },
    save(passageId, annotations) {
      const storage = getStorage()
      if (!storage) return
      try {
        storage.setItem(`${keyPrefix}${passageId}`, JSON.stringify(annotations))
      } catch {
        // Ignore storage quota / security errors cleanly
      }
    },
  }
}
