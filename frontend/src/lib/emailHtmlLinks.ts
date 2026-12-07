const ALLOWED_EMAIL_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"])
const documentsWithEmailLinkHandler = new WeakSet<Document>()

/**
 * Email HTML is displayed inside sandboxed iframes. Force actionable links to
 * open in a separate tab so they never replace the message or the app page.
 * Scripts remain disabled by each iframe's sandbox.
 */
export function prepareEmailHtmlForExternalLinks(html: string): string {
  if (!html || typeof DOMParser === "undefined") return html

  try {
    const document = new DOMParser().parseFromString(html, "text/html")
    const anchors = document.querySelectorAll<HTMLAnchorElement>("a[href]")

    anchors.forEach((anchor) => {
      const href = anchor.getAttribute("href")?.trim()
      if (!href) return

      // Keep in-email table-of-contents links inside the email document.
      if (href.startsWith("#")) {
        anchor.target = "_self"
        return
      }

      const explicitProtocol = /^([a-z][a-z\d+.-]*:)/i.exec(href)?.[1].toLowerCase()

      // Relative and protocol-relative links are still opened in a new tab.
      // Do not allow script or other active-content URL schemes from email.
      if (explicitProtocol && !ALLOWED_EMAIL_LINK_PROTOCOLS.has(explicitProtocol)) {
        anchor.removeAttribute("href")
        return
      }

      anchor.target = "_blank"
      const rel = new Set(anchor.rel.split(/\s+/).filter(Boolean))
      rel.add("noopener")
      rel.add("noreferrer")
      anchor.rel = [...rel].join(" ")
    })

    const doctype = /<!doctype\s+html[^>]*>/i.exec(html)?.[0] || "<!doctype html>"
    return `${doctype}\n${document.documentElement.outerHTML}`
  } catch {
    // Leave malformed legacy email HTML readable if parsing fails.
    return html
  }
}

/**
 * Sandboxed srcDoc iframes can silently block normal anchor navigation in
 * some browsers even when popups are allowed. Handle a genuine user click from
 * the host page and open the validated destination in the top-level window.
 * The iframe remains script-free; allow-same-origin is only used so this
 * parent-side listener can inspect the srcDoc document.
 */
export function bindEmailHtmlLinkClicks(frame: HTMLIFrameElement | null): void {
  const document = frame?.contentDocument
  const view = document?.defaultView
  if (!document || !view || documentsWithEmailLinkHandler.has(document)) return

  document.addEventListener("click", (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return

    const target = event.target
    if (!(target instanceof view.Element)) return
    const anchor = target.closest("a[href]") as HTMLAnchorElement | null
    const href = anchor?.getAttribute("href")?.trim()
    if (!anchor || !href || href.startsWith("#")) return

    try {
      const destination = new view.URL(href, document.baseURI)
      if (!ALLOWED_EMAIL_LINK_PROTOCOLS.has(destination.protocol)) {
        event.preventDefault()
        return
      }

      event.preventDefault()
      window.open(destination.href, "_blank", "noopener,noreferrer")
    } catch {
      event.preventDefault()
    }
  }, true)

  documentsWithEmailLinkHandler.add(document)
}
