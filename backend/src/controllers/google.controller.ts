import { Request, Response } from "express"
import { google } from "googleapis"
import jwt from "jsonwebtoken"
import crypto from "crypto"
import mongoose from "mongoose"
import { User } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { EmailLog } from "../models/emailLog.js"
import { PLAN_LIMITS } from "../models/user.js"
import dayjs from "dayjs"

// Helpers
export function isInvalidGrant(e: any) {
  const msg = (e?.message || "").toString().toLowerCase()
  const respErr = e?.response?.data?.error || e?.response?.data?.error_description
  return msg.includes("invalid_grant") || String(respErr || "").toLowerCase().includes("invalid_grant")
}

export function getOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID!,
    process.env.GOOGLE_CLIENT_SECRET!,
    process.env.GOOGLE_REDIRECT_URI!
  )
}

function signState(payload: Record<string, any>) {
  return jwt.sign(payload, process.env.JWT_SECRET as string, { expiresIn: "10m" })
}
function verifyState(state: string) {
  return jwt.verify(state, process.env.JWT_SECRET as string) as any
}
function signReconnectState(payload: Record<string, any>) {
  return jwt.sign(payload, process.env.JWT_SECRET as string, { expiresIn: "10m" })
}
function verifyReconnectState(state: string) {
  return jwt.verify(state, process.env.JWT_SECRET as string) as any
}

function extractEmailOnly(fromHeader?: string): string | null {
  if (!fromHeader) return null
  const m = fromHeader.match(/<([^>]+)>/)
  const raw = (m ? m[1] : fromHeader).trim().toLowerCase().replace(/^<|>$/g, "")
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : null
}
function extractDisplayName(fromHeader?: string): string | undefined {
  if (!fromHeader) return undefined
  const angleIdx = fromHeader.indexOf("<")
  const name = angleIdx > 0 ? fromHeader.slice(0, angleIdx).trim() : ""
  return name.replace(/^"|"$/g, "") || undefined
}

function fillPlaceholders(tpl: string, vars: Record<string, string | undefined>) {
  return (tpl || "").replace(/{{\s*(firstName|companyName)\s*}}/gi, (_m, key) => {
    const k = String(key).replace(/\s+/g, "")
    const map: Record<string, string | undefined> = {
      firstName: vars.firstName,
      companyName: vars.companyName,
    }
    return (map[k] ?? "").toString()
  })
}
function inferFirstNameFromEmail(email: string) {
  const local = (email || "").split("@")[0] || ""
  const token = local.split(/[.\-_]/)[0] || local
  return token ? token.charAt(0).toUpperCase() + token.slice(1) : ""
}

// tracking
function newTrackingId() {
  return crypto.randomBytes(16).toString("hex")
}
function injectOpenPixel(html: string, baseUrl: string, trackingId: string) {
  const pixelUrl = `${baseUrl}/t/open.gif?tid=${trackingId}`
  const pixel = `<img src="${pixelUrl}" alt="" width="1" height="1" style="display:block;width:1px;height:1px;border:0;outline:0;" />`
  return html.includes("</body>")
    ? html.replace(/<\/body>/i, `${pixel}</body>`)
    : html + pixel
}

type SendHtmlEmailOpts = {
  auth: any
  from: string
  to: string
  subject: string
  html: string
  threadId?: string
  inReplyTo?: string
  references?: string
  replyTo?: string
}

export async function sendHtmlEmail(opts: SendHtmlEmailOpts) {
  const gmail = google.gmail({ version: "v1", auth: opts.auth })

  const headers = [
    `From: <${opts.from}>`,
    `To: <${opts.to}>`,
    `Subject: ${opts.subject}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/html; charset="UTF-8"`,
  ]
  if (opts.replyTo)   headers.push(`Reply-To: <${opts.replyTo}>`)
  if (opts.inReplyTo) headers.push(`In-Reply-To: ${opts.inReplyTo}`)
  if (opts.references) headers.push(`References: ${opts.references}`)

  const raw = Buffer
    .from(headers.join("\r\n") + `\r\n\r\n${opts.html}`, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")

  const res = await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw, threadId: opts.threadId }
  })

  const id = res.data.id || ""
  const threadId = res.data.threadId || opts.threadId || ""

  // Recupera o Message-ID SMTP (necessário pra threading In-Reply-To/References do reply).
  let messageId: string | null = null
  if (id) {
    try {
      const meta = await gmail.users.messages.get({
        userId: "me",
        id,
        format: "metadata",
        metadataHeaders: ["Message-Id"],
      })
      const hdrs = meta.data.payload?.headers || []
      messageId = hdrs.find(h => (h.name || "").toLowerCase() === "message-id")?.value || null
    } catch {
      messageId = null
    }
  }

  return { id, threadId, messageId }
}

// ======= LEITURA DE E-MAIL / ESCOPO READONLY COMENTADOS ========

// const GMAIL_READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly"
// async function ensureGmailReadGranted(oauth2: any, tokens: any) {
//   const scopes = (tokens?.scope || "").split(" ").filter(Boolean)
//   const scopeOK = scopes.includes(GMAIL_READ_SCOPE)
//   try {
//     const gmail = google.gmail({ version: "v1", auth: oauth2 })
//     await gmail.users.messages.list({ userId: "me", maxResults: 1 })
//     return true
//   } catch (e: any) {
//     if (e?.code === 403 || e?.response?.status === 403) return false
//     return scopeOK ? true : false
//   }
// }

// OAuth start
export async function startGoogleOAuth(_req: Request, res: Response) {
  const oauth2 = getOAuthClient()
  const state = signState({ purpose: "google_oauth_state" })
  const url = oauth2.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: [
      "https://www.googleapis.com/auth/gmail.send",
      // "https://www.googleapis.com/auth/gmail.readonly", // escopo de leitura removido
      "openid", "email", "profile",
    ],
      state,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
  })
  return res.redirect(url)
}

// Unified callback
export async function googleUnifiedCallback(req: Request, res: Response) {
  const { code, state } = req.query as { code?: string; state?: string }
  if (!code || !state) return res.status(400).send("missing code/state")

  let parsed: any | null = null
  try { parsed = verifyState(state) } catch {}
  if (!parsed) { try { parsed = verifyReconnectState(state) } catch {} }
  if (!parsed) return res.status(400).send("invalid/expired state")

  const oauth2 = getOAuthClient()
  const FRONT = process.env.FRONT_BASE_URL ?? "http://localhost:5173"

  if (parsed.purpose === "google_oauth_state") {
    try {
      const { tokens } = await oauth2.getToken({ code, redirect_uri: process.env.GOOGLE_REDIRECT_URI! })
      oauth2.setCredentials(tokens)

      // --- cheque de leitura do Gmail desativado ---
      // const canRead = await ensureGmailReadGranted(oauth2, tokens)
      // if (!canRead) {
      //   const msg = "Você precisa permitir leitura do Gmail para criar a conta."
      //   return res.redirect(`${FRONT}/register?gmail=error&error=${encodeURIComponent(msg)}`)
      // }

      const oauth = google.oauth2({ version: "v2", auth: oauth2 })
      const me = await oauth.userinfo.get()
      const gmailEmail = (me.data.email || "").toLowerCase()
      if (!gmailEmail) return res.status(400).send("email not available")

      let user = await User.findOne({ email: gmailEmail })
      if (!user) {
        user = await User.create({
          email: gmailEmail,
          status: "pending",
          role: "Creator",
          google: { email: gmailEmail, refreshToken: tokens.refresh_token ?? undefined },
        })
      } else if (tokens.refresh_token && (!user.google || !user.google.refreshToken)) {
        user.google = { ...(user.google || {}), email: gmailEmail, refreshToken: tokens.refresh_token }
        await user.save()
      }

      const registrationToken = jwt.sign(
        { uid: user.id, purpose: "complete_registration" },
        process.env.JWT_SECRET as string,
        { expiresIn: "15m" }
      )
      const to =
        `${FRONT}/register?gmail=connected` +
        `&email=${encodeURIComponent(gmailEmail)}` +
        `&rt=${registrationToken}`
      return res.redirect(to)
    } catch (e) {
      console.error("google callback (register) error:", e)
      return res.redirect(`${FRONT}/register?gmail=error&error=${encodeURIComponent("Falha ao conectar com o Google")}`)
    }
  }

  if (parsed.purpose === "google_reconnect") {
    const returnTo = typeof parsed.returnTo === "string" ? parsed.returnTo : "/"
    try {
      const { tokens } = await oauth2.getToken({ code, redirect_uri: process.env.GOOGLE_REDIRECT_URI! })
      oauth2.setCredentials(tokens)

      // --- cheque de leitura do Gmail desativado ---
      // const canRead = await ensureGmailReadGranted(oauth2, tokens)
      // if (!canRead) return res.redirect(`${FRONT}${returnTo}?gmail=error&reason=read_scope_denied`)

      const oauth = google.oauth2({ version: "v2", auth: oauth2 })
      const me = await oauth.userinfo.get()
      const gmailEmail = (me.data.email || "").toLowerCase()
      if (!gmailEmail) return res.redirect(`${FRONT}${returnTo}?gmail=error&reason=email_unavailable`)

      const user = await User.findById(parsed.uid)
      if (!user) return res.redirect(`${FRONT}${returnTo}?gmail=error&reason=user_not_found`)

      if (!tokens.refresh_token) {
        return res.status(400).redirect(`${FRONT}${returnTo}?gmail=error&reason=no_refresh_token`)
      }

      user.google = { ...(user.google || {}), email: gmailEmail, refreshToken: tokens.refresh_token }
      await user.save()

      return res.redirect(`${FRONT}${returnTo}?gmail=connected`)
    } catch (e) {
      console.error("google callback (reconnect) error:", e)
      const returnTo = typeof parsed.returnTo === "string" ? parsed.returnTo : "/"
      return res.redirect(`${FRONT}${returnTo}?gmail=error&reason=callback_failure`)
    }
  }

  return res.status(400).send("invalid state purpose")
}

// Reconnect links/handlers
export async function getGoogleReconnectLink(req: Request, res: Response) {
  const authUser = (req as any).user
  const userId = String(authUser?._id || authUser?.id || "")
  if (!userId) return res.status(401).send("unauthorized")

  const returnTo = typeof req.query.returnTo === "string" ? req.query.returnTo : "/"
  const state = signReconnectState({ purpose: "google_reconnect", uid: userId, returnTo })

  const oauth2 = getOAuthClient()
  const url = oauth2.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: [
      "https://www.googleapis.com/auth/gmail.send",
      // "https://www.googleapis.com/auth/gmail.readonly", // escopo de leitura removido
      "openid","email","profile",
    ],
    state,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
  })

  return res.json({ url })
}

export async function startGoogleReconnect(req: Request, res: Response) {
  const authUser = (req as any).user
  const userId = String(authUser?._id || authUser?.id || "")
  if (!userId) return res.status(401).send("unauthorized")

  const returnTo = typeof req.query.returnTo === "string" ? req.query.returnTo : "/"
  const state = signReconnectState({ purpose: "google_reconnect", uid: userId, returnTo })

  const oauth2 = getOAuthClient()
  const url = oauth2.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: true,
    scope: [
      "https://www.googleapis.com/auth/gmail.send",
      // "https://www.googleapis.com/auth/gmail.readonly", // escopo de leitura removido
      "openid","email","profile",
    ],
    state,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI!,
  })

  return res.redirect(url)
}

// ============ BUSCA DE EMAILS ============
//
// TODA A SEÇÃO ABAIXO FOI COMENTADA PARA REMOVER LEITURA DA CAIXA
// DE E-MAIL DO USUÁRIO VIA GMAIL API (messages.list / messages.get)

/*
type SenderSubject = { id: string; subject: string; date: string }

type SenderBucket = {
  contactEmail: string
  displayName?: string
  subjects: SenderSubject[]
  latestDate?: string
  totalFromCount: number
  sourceLabels: Set<string> // "INBOX", "SENT", etc.
}

// ATUALIZADO: agora aceita searchQuery que vem do handler já montado
export type SearchEmailsParams = {
  refreshToken: string
  months?: number // fallback se não mandarem dateFrom/dateTo
  page?: number
  limit?: number
  perSenderSubjects?: number
  labels?: string[]        // ["INBOX","SENT"] etc
  searchQuery?: string     // query final pro Gmail (after:/before:/from:/subject:/...)
  maxMessagesScan?: number
  concurrency?: number
}

export type SearchEmailsResultItem = {
  contactEmail: string
  displayName?: string
  subjects: SenderSubject[]
  latestDate?: string
  totalFromCount: number
  sourceLabels: string[]
}

export type SearchEmailsResult = {
  items: SearchEmailsResultItem[]
  page: number
  limit: number
  hasNext: boolean
  totalUniqueSenders: number
  scanned: { messages: number; pages: number }
}

// ATUALIZADO: usa searchQuery se veio; se não, cai no mais antigo "newer_than:Xm"
export async function searchEmailsUser({
  refreshToken,
  months = 2,
  page = 1,
  limit = 20,
  perSenderSubjects = 2,
  labels = ["INBOX", "SENT"],
  searchQuery = "",
  maxMessagesScan = 5000,
  concurrency = 10,
}: SearchEmailsParams): Promise<SearchEmailsResult> {
  const oauth2 = getOAuthClient()
  oauth2.setCredentials({ refresh_token: refreshToken })
  const gmail = google.gmail({ version: "v1", auth: oauth2 })

  // Monta q final que vai pro Gmail.
  // Se o handler já construiu algo (after:/before:/text etc.), usamos isso.
  // Se NÃO veio nada, mantemos o fallback antigo newer_than.
  const q = searchQuery && searchQuery.trim().length > 0
    ? searchQuery.trim()
    : `newer_than:${months}m`

  let scannedMessages = 0
  let scannedPages = 0
  const bySender = new Map<string, SenderBucket>()
  const targetUniqueSenders = page * limit + 1

  // controlador de concorrência
  let inFlight = 0
  const run = async <T>(fn: () => Promise<T>) => {
    while (inFlight >= concurrency) {
      await new Promise((r) => setTimeout(r, 0))
    }
    inFlight++
    try {
      return await fn()
    } finally {
      inFlight--
    }
  }

  for (const labelId of labels) {
    let pageToken: string | undefined

    outerPerLabel:
    do {
      const list = await gmail.users.messages.list({
        userId: "me",
        labelIds: [labelId],
        q,
        maxResults: 100,
        pageToken,
      })
      scannedPages++
      pageToken = list.data.nextPageToken || undefined

      const ids = list.data.messages?.map(m => m.id!).filter(Boolean) ?? []
      if (!ids.length) break

      for (const id of ids) {
        if (scannedMessages >= maxMessagesScan) break outerPerLabel
        scannedMessages++

        await run(async () => {
          const msg = await gmail.users.messages.get({
            userId: "me",
            id,
            format: "metadata",
            metadataHeaders: ["From","To","Subject","Date"],
          })

          const headers = msg.data.payload?.headers || []
          const pick = (n: string) =>
            headers.find(h => (h.name || "").toLowerCase() === n.toLowerCase())?.value || ""

          const fromRaw = pick("From")
          const toRaw   = pick("To")
          const subj    = pick("Subject") || "(no subject)"
          const dateStr = pick("Date")

          // quem é o "contato" depende da label:
          // - INBOX: quem me mandou (From)
          // - SENT: para quem eu enviei (To)
          const chosenRaw = labelId === "INBOX"
            ? fromRaw
            : (toRaw || "").split(",")[0]?.trim()

          const contactEmail = extractEmailOnly(chosenRaw || "") || ""
          if (!contactEmail) return

          const contactName = labelId === "INBOX"
            ? extractDisplayName(fromRaw || "")
            : extractDisplayName(chosenRaw || "")

          // pega melhor data possível
          const internalDateMs = msg.data.internalDate ? Number(msg.data.internalDate) : undefined
          const d = dateStr
            ? new Date(dateStr)
            : internalDateMs
              ? new Date(internalDateMs)
              : new Date()
          const iso = d.toISOString()

          // agrupa por contato
          let bucket = bySender.get(contactEmail)
          if (!bucket) {
            bucket = {
              contactEmail,
              displayName: contactName,
              subjects: [],
              latestDate: iso,
              totalFromCount: 0,
              sourceLabels: new Set<string>(),
            }
            bySender.set(contactEmail, bucket)
          }

          bucket.sourceLabels.add(labelId)
          bucket.totalFromCount += 1
          if (!bucket.latestDate || iso > bucket.latestDate) {
            bucket.latestDate = iso
          }

          if (bucket.subjects.length < perSenderSubjects) {
            bucket.subjects.push({
              id: msg.data.id || "",
              subject: subj,
              date: iso,
            })
            bucket.subjects.sort((a, b) => (a.date < b.date ? 1 : -1))
          }
        })

        // paramos cedo se já temos contatos suficientes pra cobrir a página solicitada
        if (bySender.size >= targetUniqueSenders) break outerPerLabel
      }
    } while (pageToken)
  }

  // ordena buckets por "última atividade" desc
  const all = Array.from(bySender.values()).sort((a, b) => {
    if (!a.latestDate && !b.latestDate) return 0
    if (!a.latestDate) return 1
    if (!b.latestDate) return -1
    return a.latestDate < b.latestDate ? 1 : -1
  })

  const totalUniqueSenders = all.length
  const start = (page - 1) * limit
  const end = start + limit
  const slice = all.slice(start, end)

  return {
    items: slice.map(b => ({
      contactEmail: b.contactEmail,
      displayName: b.displayName,
      subjects: b.subjects.slice(0, perSenderSubjects),
      latestDate: b.latestDate,
      totalFromCount: b.totalFromCount,
      sourceLabels: Array.from(b.sourceLabels),
    })),
    page,
    limit,
    hasNext: end < totalUniqueSenders,
    totalUniqueSenders,
    scanned: { messages: scannedMessages, pages: scannedPages },
  }
}

// ============ HANDLER DE BUSCA ATUALIZADO ============
//
// Aceita:
// - userId (obrigatório)
// - query        -> texto livre tipo Gmail: "from:sephora subject:invoice has:attachment"
// - dateFrom     -> "2025-01-01"
// - dateTo       -> "2025-01-31"
// - labels       -> &labels=INBOX&labels=SENT (pode mandar 0,1 ou várias)
// - months       -> fallback histórico se não mandar data (default 6)
// - page / limit / per (paginação)
//
// Monta uma única searchQuery combinada com after:/before: + queryText
//
export async function searchEmailsHandler(req: Request, res: Response) {
  try {
    // -------- valida user ----------
    const userId = typeof req.query.userId === "string" ? req.query.userId : ""
    if (!userId) {
      return res.status(400).json({ error: "userId required in query ?userId=" })
    }
    const user = await User.findById(userId).lean()
    const refreshToken = user?.google?.refreshToken
    if (!refreshToken) {
      return res.status(400).json({ error: "User not connected to Gmail" })
    }

    // -------- paginação ----------
    const page = Math.max(Number(req.query.page || 1), 1)
    const limit = Math.min(Math.max(Number(req.query.limit || 15), 1), 50)
    const per = Math.min(Math.max(Number(req.query.per || 2), 1), 5)

    // -------- datas ----------
    // esperado: "YYYY-MM-DD"
    const dateFromRaw = typeof req.query.dateFrom === "string" ? req.query.dateFrom : ""
    const dateToRaw   = typeof req.query.dateTo   === "string" ? req.query.dateTo   : ""

    function normalizeDate(d: string) {
      // "2025-01-31" -> "2025/01/31"
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return ""
      const [yyyy, mm, dd] = d.split("-")
      return `${yyyy}/${mm}/${dd}`
    }

    const dateFromNorm = normalizeDate(dateFromRaw)
    const dateToNorm   = normalizeDate(dateToRaw)

    // -------- fallback histórico se não tiver data explícita ----------
    const months = Number(req.query.months || 1)

    // -------- texto livre ----------
    const freeQuery = typeof req.query.query === "string" ? req.query.query.trim() : ""

    // -------- labels ----------
    // pode vir várias: ?labels=INBOX&labels=SENT
    let labelsToFetch: string[] = []
    if (Array.isArray(req.query.labels)) {
      labelsToFetch = (req.query.labels as string[]).filter(Boolean)
    } else if (typeof req.query.labels === "string") {
      labelsToFetch = [req.query.labels]
    }
    // se o front mandar nada marcado, a gente aplica default inbox+sent
    if (labelsToFetch.length === 0) {
      labelsToFetch = ["INBOX", "SENT"]
    }

    // -------- monta query pro Gmail ----------
    const queryParts: string[] = []
    if (dateFromNorm) {
      queryParts.push(`after:${dateFromNorm}`)
    }
    if (dateToNorm) {
      // Gmail "before:" é estritamente anterior à data dada.
      // Se você quiser incluir o dia final, poderia somar 1 dia aqui.
      queryParts.push(`before:${dateToNorm}`)
    }
    if (freeQuery) {
      queryParts.push(freeQuery)
    }
    const gmailQuery = queryParts.join(" ").trim()
    // Exemplo resultante:
    // "after:2025/01/01 before:2025/01/31 subject:invoice from:amazon"

    // -------- chama camada de busca ----------
    const result = await searchEmailsUser({
      refreshToken,
      months,                // ainda usamos para limitar escopo se gmailQuery vier vazio
      page,
      limit,
      perSenderSubjects: per,
      labels: labelsToFetch,
      searchQuery: gmailQuery,
      maxMessagesScan: 500,
      concurrency: 10,
    })

    res.json(result)
  } catch (e: any) {
    console.error(e)
    res.status(500).json({ error: e?.message || "Failed to search emails" })
  }
}
*/

// ============ ENVIO DE EMAILS DA BRAND (inalterado) ============

export async function sendBrandEmailsHandler(req: Request, res: Response) {
  try {
    const authUser = (req as any).user
    const userId = String(authUser?._id || authUser?.id || "")
    if (!userId) return res.status(401).send("unauthorized")

    const { brandId, emails, template } = req.body as {
      brandId: string; emails: string[]; template: { title: string; body: string }
    }
    if (!brandId || !Array.isArray(emails) || emails.length === 0) {
      return res.status(400).send("payload inválido")
    }

    const user = await User.findById(userId).lean()
    if (!user) return res.status(404).send("user not found")

    const plan = (user as any).plan || "free"
    const monthLimit = PLAN_LIMITS[plan as "free" | "pro"].emailsPerMonth

    const monthKey = dayjs().format("YYYY-MM")
    const usage = (user as any).emailUsage || { monthKey, sent: 0 }
    const usedThisMonth = usage.monthKey === monthKey ? (usage.sent || 0) : 0
    const remaining = Math.max(0, monthLimit - usedThisMonth)

    if (emails.length > remaining) {
      return res.status(403).json({
        error: "email_month_quota_exceeded",
        message: "Limite mensal de envios atingido para o seu plano.",
        limit: monthLimit,
        used: usedThisMonth,
        remaining,
        requested: emails.length,
      })
    }

    const refreshToken = user?.google?.refreshToken
    if (!refreshToken) {
      return res.status(401).json({ code: "google_reauth_required", message: "User not connected to Gmail" })
    }

    const fromAddress = (user.google?.email || (user as any).email || "").toLowerCase()
    if (!fromAddress) return res.status(400).send("sender email not available")

    const brand = await Brand.findById(brandId).lean()
    if (!brand) return res.status(404).send("brand não encontrada")

    const normalizedList = (brand as any).emailList?.map((e: any) =>
      typeof e === "string" ? { email: e, pro: false } : { ...e, pro: !!e?.pro }
    ) || []
    const infoByEmail = new Map<string, { firstname?: string; pro?: boolean }>(
      normalizedList.filter((e: any) => e?.email)
        .map((e: any) => [String(e.email).toLowerCase(), { firstname: e.firstname, pro: !!e.pro }])
    )

    const proTargets = emails
      .map((raw) => String(raw || "").trim().toLowerCase())
      .filter((to) => !!to && infoByEmail.get(to)?.pro === true)

    if (proTargets.length > 0 && plan !== "pro") {
      return res.status(403).json({
        error: "not_authorized",
        message: "Seu plano atual não permite enviar para emails PRO.",
      })
    }

    const oauth2 = getOAuthClient()
    oauth2.setCredentials({ refresh_token: refreshToken })
    try {
      await oauth2.getAccessToken()
    } catch (e: any) {
      if (isInvalidGrant(e)) {
        return res.status(401).json({
          code: "google_reauth_required",
          message: "Your Google session expired. Please reconnect Gmail."
        })
      }
    }

    const st = (user as any).followupSettings || {}
    const followupEnabled = plan === "pro" && !!st.enabled
    const delayDays = Number.isFinite(st.delayDays) ? st.delayDays : 15
    const maxCount = Number.isFinite(st.maxCount) ? st.maxCount : 0

    let sent = 0
    const failed: { email: string; error: string }[] = []
    const logBatch: any[] = []

    const BASE = process.env.PUBLIC_API_BASE_URL || "http://localhost:3000"
    const REPLY_DOMAIN = (process.env.REPLY_DOMAIN || "").trim()

    for (const raw of emails) {
      const to = String(raw || "").trim()
      if (!to) continue
      const info = infoByEmail.get(to.toLowerCase())
      const firstName = info?.firstname || inferFirstNameFromEmail(to)

      const subject = fillPlaceholders(template?.title || "", { firstName, companyName: (brand as any).name })
      const html = fillPlaceholders(template?.body || "", { firstName, companyName: (brand as any).name })

      const trackingId = newTrackingId()
      const trackedHtml = injectOpenPixel(html, BASE, trackingId)

      // Pré-gera o _id do log pra usar como local-part do Reply-To.
      const logId = new mongoose.Types.ObjectId()
      const replyTo = REPLY_DOMAIN ? `${logId.toString()}@${REPLY_DOMAIN}` : undefined

      try {
        const { id: msgId, threadId, messageId } = await sendHtmlEmail({
          auth: oauth2, from: fromAddress, to, subject, html: trackedHtml, replyTo,
        })
        sent++

        logBatch.push({
          _id: logId,
          userId,
          brandId: String((brand as any)._id),
          to: to.toLowerCase(),
          from: fromAddress,
          subject,
          status: "sent",
          createdAt: new Date(),

          idInGmail: msgId,
          messageId: messageId || null,
          replyToId: null,
          threadId: threadId || null,

          isFollowup: false,
          followupIndex: 0,
          replied: false,
          followupDelayDays: delayDays,
          followupMax: maxCount,
          nextFollowupAt:
            followupEnabled && threadId
              ? dayjs().add(delayDays, "day").toDate()
              : null,

          trackingId,
          openEvents: [],
          firstOpenAt: null,
        })
      } catch (e: any) {
        if (isInvalidGrant(e)) {
          logBatch.push({
            userId, brandId: String((brand as any)._id),
            to: to.toLowerCase(), from: fromAddress, subject,
            status: "failed",
            createdAt: new Date(),
            idInGmail: null,
            replyToId: null,
            threadId: null,
            isFollowup: false,
            followupIndex: 0,
            replied: false,
            followupDelayDays: delayDays,
            followupMax: maxCount,
            nextFollowupAt: null,

            trackingId: null,
            openEvents: [],
            firstOpenAt: null,
          })
          if (logBatch.length) {
            await EmailLog.insertMany(logBatch, { ordered: false }).catch(() => {})
          }
          return res.status(401).json({
            code: "google_reauth_required",
            message: "Your Google session expired. Please reconnect Gmail."
          })
        }
        failed.push({ email: to, error: e?.message || "send error" })
        logBatch.push({
          userId, brandId: String((brand as any)._id),
          to: to.toLowerCase(), from: fromAddress, subject,
          status: "failed",
          createdAt: new Date(),
          idInGmail: null,
          replyToId: null,
          threadId: null,
          isFollowup: false,
          followupIndex: 0,
          replied: false,
          followupDelayDays: delayDays,
          followupMax: maxCount,
          nextFollowupAt: null,

          trackingId: null,
          openEvents: [],
          firstOpenAt: null,
        })
      }
    }

    if (logBatch.length) {
      await EmailLog.insertMany(logBatch, { ordered: false }).catch(err => {
        console.error("EmailLog insert error:", err)
      })
    }

    if (sent > 0) {
      const monthKey = dayjs().format("YYYY-MM")
      await User.updateOne(
        { _id: userId },
        {
          $inc: { totalEmailsSent: sent, "emailUsage.sent": sent },
          $set: { "emailUsage.monthKey": monthKey },
        }
      ).catch(err => console.error("User counters update error:", err))
    }

    let freshUser: any = null
    try {
      const doc = await User.findById(userId)
      freshUser = doc ? doc.toJSON() : null
    } catch (err) {
      console.error("load fresh user error:", err)
    }

    return res.json({ ok: true, sent, failed, ...(freshUser ? { user: freshUser } : {}) })
  } catch (e: any) {
    console.error("sendBrandEmails error:", e)
    return res.status(500).send(e?.message || "internal error")
  }
}

// ============ E-MAIL SISTÊMICO (inalterado) ============

export async function sendSystemEmail(to: string, subject: string, html: string) {
  const refreshToken = process.env.GOOGLE_SYSTEM_REFRESH_TOKEN
  const from = process.env.GOOGLE_SYSTEM_SENDER
  if (!refreshToken || !from) {
    console.error("System mailer not configured", { hasRefresh: !!refreshToken, from })
    throw new Error("System mailer not configured")
  }

  const oauth2 = getOAuthClient()
  oauth2.setCredentials({ refresh_token: refreshToken })

  try {
    const at = await oauth2.getAccessToken()
    if (!at?.token) console.warn("No access_token returned from getAccessToken()")
  } catch (e: any) {
    console.error("getAccessToken FAILED:", e?.response?.data || e)
    throw new Error("failed_to_refresh_system_mail_token")
  }

  try {
    console.log("Sending system email", { from, to, subject })
    return await sendHtmlEmail({ auth: oauth2, from, to, subject, html })
  } catch (e: any) {
    console.error("sendHtmlEmail FAILED:", {
      message: e?.message,
      status: e?.response?.status,
      data: e?.response?.data,
    })
    throw e
  }
}

export async function sendPasswordResetEmail(to: string, resetUrl: string) {
  const subject = "WeCollably - Password Reset"
  const html = `
    <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;text-align:center;">
      <h1 style="font-size:28px;font-weight:800;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);background-clip:text;-webkit-background-clip:text;color:transparent;-webkit-text-fill-color:transparent;margin-bottom:16px;">
        WeCollably
      </h1>
      <h2 style="margin-top:0;">Password Reset</h2>
      <p>You requested to reset your password.</p>
      <p>Click the button below to create a new password. This link will expire in 30 minutes.</p>
      <p style="margin:24px 0;">
        <a href="${resetUrl}" style="display:inline-block;padding:12px 18px;text-decoration:none;border-radius:8px;background:linear-gradient(45deg,#f3bf3f,#e87428,#bf2d99,#5e51a8);color:#fff;font-weight:600;">
          Reset My Password
        </a>
      </p>
      <p>If you did not request this, please ignore this email.</p>
      <hr style="border:none;border-top:1px solid #eee;margin:24px 0;" />
      <p style="font-size:12px;color:#666;">Link: <a href="${resetUrl}">${resetUrl}</a></p>
    </div>
  `
  return sendSystemEmail(to, subject, html)
}