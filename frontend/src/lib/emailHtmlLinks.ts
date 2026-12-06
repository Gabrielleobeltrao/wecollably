const ALLOWED_EMAIL_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"])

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
