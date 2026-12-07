import { isBlockElement, isSkippedElement } from '../utils/dom'

export type IndexToken =
  | { kind: 'text'; node: Text; preformatted: boolean }
  | { kind: 'br'; element: Element }
  | { kind: 'block-break'; element: Element }

function isPreformatted(el: Element | null): boolean {
  if (!el) return false
  if (el.tagName === 'PRE') return true
  if (typeof getComputedStyle === 'function') {
    const ws = getComputedStyle(el).whiteSpace
    return ws === 'pre' || ws === 'pre-wrap' || ws === 'break-spaces'
  }
  return false
}

/**
 * Traverses the container with TreeWalker in document order without mutating the DOM,
 * producing text-node, <br>, and block-boundary tokens.
 */
export function collectTextTokens(container: HTMLElement): IndexToken[] {
  if (typeof document === 'undefined') return []

  const tokens: IndexToken[] = []

  const walker = document.createTreeWalker(
    container,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as Element
          if (isSkippedElement(el)) {
            return NodeFilter.FILTER_REJECT
          }
          return NodeFilter.FILTER_ACCEPT
        }
        if (node.nodeType === Node.TEXT_NODE) {
          return (node as Text).data.length > 0
            ? NodeFilter.FILTER_ACCEPT
            : NodeFilter.FILTER_SKIP
        }
        return NodeFilter.FILTER_SKIP
      },
    },
  )

  const blockStack: Element[] = []
  let current: Node | null = walker.nextNode()

  while (current) {
    // Close any blocks on the stack that do not contain `current`.
    while (blockStack.length > 0) {
      const top = blockStack[blockStack.length - 1]!
      if (top.contains(current)) break
      blockStack.pop()
      tokens.push({ kind: 'block-break', element: top })
    }

    if (current.nodeType === Node.ELEMENT_NODE) {
      const el = current as Element
      if (el.tagName === 'BR') {
        tokens.push({ kind: 'br', element: el })
      } else if (isBlockElement(el)) {
        tokens.push({ kind: 'block-break', element: el })
        blockStack.push(el)
      }
    } else if (current.nodeType === Node.TEXT_NODE) {
      const textNode = current as Text
      tokens.push({
        kind: 'text',
        node: textNode,
        preformatted: isPreformatted(textNode.parentElement),
      })
    }

    current = walker.nextNode()
  }

  while (blockStack.length > 0) {
    const top = blockStack.pop()!
    tokens.push({ kind: 'block-break', element: top })
  }

  return tokens
}
