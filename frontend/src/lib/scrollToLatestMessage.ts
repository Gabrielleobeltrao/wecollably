/** Keep the newest message header at the top of its own conversation pane. */
export function scrollElementToTopOfContainer(container: HTMLElement | null, target: HTMLElement | null) {
  if (!container || !target) return

  const containerRect = container.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  const top = container.scrollTop + targetRect.top - containerRect.top
  const hasOwnScrollArea = container.scrollHeight > container.clientHeight + 1

  if (hasOwnScrollArea) {
    container.scrollTo({ top: Math.max(0, top), behavior: "auto" })
    return
  }

  // The admin inbox uses a page-scrolling layout on narrow screens. Preserve
  // the same visual anchor there when the message pane has no own scrollbar.
  target.scrollIntoView({ block: "start", behavior: "auto" })
}
