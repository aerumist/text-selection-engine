import { act, createElement, createRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { AnnotatablePassage } from '../src/react'
import type { TextAnnotation, TextAnnotator } from '../src'

describe('React adapter <AnnotatablePassage />', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  test('mounts, syncs annotations without re-rendering on selection, and cleans up on unmount', async () => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const ref = createRef<TextAnnotator | null>()
    const onAnnotationChange = vi.fn()

    const initialAnnotations: TextAnnotation[] = [
      {
        id: 'ann-1',
        passageId: 'react-01',
        startOffset: 0,
        endOffset: 5,
        selectedText: 'Hello',
        type: 'highlight',
        color: 'yellow',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]

    await act(async () => {
      root.render(
        createElement(AnnotatablePassage, {
          ref,
          passageId: 'react-01',
          content: createElement('p', null, 'Hello React world'),
          annotations: initialAnnotations,
          onAnnotationChange,
        }),
      )
    })

    expect(ref.current).not.toBeNull()
    expect(ref.current!.getAnnotations().length).toBe(1)
    expect(ref.current!.getNormalizedText()).toBe('Hello React world')

    act(() => {
      ref.current!.setSelection(6, 11)
      ref.current!.createHighlight({ color: 'blue' })
    })

    expect(onAnnotationChange).toHaveBeenCalledTimes(1)
    expect(ref.current!.getAnnotations().length).toBe(2)

    await act(async () => {
      root.unmount()
    })

    expect(document.querySelector('.tse-handles-layer')).toBeNull()
  })
})
