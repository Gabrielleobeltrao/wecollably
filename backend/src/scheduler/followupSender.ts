import dayjs from "dayjs"
import { google } from "googleapis"
import mongoose from "mongoose"
import { PLAN_LIMITS, User } from "../models/user.js"
import { Brand } from "../models/brand.js"
import { EmailLog } from "../models/emailLog.js"
import { getOAuthClient, isInvalidGrant, sendHtmlEmail } from "../controllers/google.controller.js"

// ========= Configurações do job =========
const MAX_CLAIMS_PER_RUN = 200               // quantos follow-ups processar por execução
const RESCHEDULE_ON_ERROR_MINUTES = 60       // reagendar em caso de erro transitório

// ---- Tipos auxiliares ----
type FUSettings = {
  enabled?: boolean
  delayDays?: number
  maxCount?: number
  monthlyLimit?: number | null
}

// ---- Helpers de data e limites ----
function getMonthKey() {
  return dayjs().format("YYYY-MM")
}

function remainingFollowupsForUser(user: any) {
  const monthlyLimit: number | null = user?.followupSettings?.monthlyLimit ?? null
  if (monthlyLimit == null) return Infinity
  const mk = getMonthKey()
  const fu = user?.followupUsage || { monthKey: mk, sent: 0 }
  const used = fu.monthKey === mk ? (fu.sent || 0) : 0
  return Math.max(0, monthlyLimit - used)
}

function remainingEmailsForUser(user: any) {
  const plan = (user?.plan || "free") as "free" | "pro"
  const limit =
    typeof user?.getMonthlyEmailLimit === "function"
      ? user.getMonthlyEmailLimit()
      : PLAN_LIMITS[plan]?.emailsPerMonth ?? PLAN_LIMITS.free.emailsPerMonth
  const mk = getMonthKey()
  const usage = user?.emailUsage || { monthKey: mk, sent: 0 }
  const used = usage.monthKey === mk ? (usage.sent || 0) : 0
  return Math.max(0, limit - used)
}

// ---- Mesmo comportamento do outro handler ----
// Substitui {{firstName}} e {{companyName}} (case-insensitive dentro das chaves)
function fillPlaceholders(template: string, vars: { firstName?: string; companyName?: string }) {
  if (!template) return template
  let out = template

  // normalizar chaves tipo {{firstName}} / {{firstname}} / {{ firstName }}
  const replacers: [RegExp, string | undefined][] = [
    [/\{\{\s*firstName\s*\}\}/gi, vars.firstName],
    [/\{\{\s*companyName\s*\}\}/gi, vars.companyName],
  ]

  for (const [regex, value] of replacers) {
    out = out.replace(regex, value ?? "")
  }

  return out
}

// Inferir firstName a partir do email caso não tenha salvo (mesma ideia do outro lado)
function inferFirstNameFromEmail(email: string | undefined | null) {
  if (!email) return ""
  const local = String(email).split("@")[0] || ""
  // pega só antes de '.' ou '_' e capitaliza
  const raw = local.split(/[._-]/)[0] || local
  if (!raw) return ""
  return raw.charAt(0).toUpperCase() + raw.slice(1)
}

// ---- Helper: pega o "Message-Id" SMTP do Gmail de um messageId do Gmail ----
async function getSmtpMessageIdHeader(oauth2: any, gmailId: string): Promise<string | null> {
  try {
    const gmail = google.gmail({ version: "v1", auth: oauth2 })
    const msg = await gmail.users.messages.get({
      userId: "me",
      id: gmailId,
      format: "metadata",
      metadataHeaders: ["Message-Id", "References"],
    })
    const headers = msg.data.payload?.headers || []
    const pick = (name: string) =>
      headers.find(h => (h.name || "").toLowerCase() === name.toLowerCase())?.value || ""
    const messageId = pick("Message-Id") || null
    return messageId
  } catch {
    return null
  }
}

// ---- Processamento de um único seed (um follow-up "vencido") ----
async function processOneSeed(seed: any) {
  // 1) Carrega usuário e valida pré-condições
  const user = await User.findById(seed.userId)
  if (!user) return

  const plan = user.plan || "free"
  const {
    enabled: fuEnabled = false,
    delayDays = 15,
    maxCount = 0,
  } = ((user as any)?.followupSettings ?? {}) as FUSettings

  if (plan !== "pro" || !fuEnabled) {
    // Desativa a cadeia para esta thread inteira
    await EmailLog.updateMany(
      { threadId: seed.threadId, userId: seed.userId },
      { $set: { nextFollowupAt: null } }
    )
    return
  }

  // 2) Pega o último log da thread (do próprio usuário)
  const last = await EmailLog.findOne({
    threadId: seed.threadId,
    userId: seed.userId,
  }).sort({ followupIndex: -1, createdAt: -1 })

  const prevIndex = last?.followupIndex ?? 0

  // 3) Checa máximo de follow-ups
  if (prevIndex >= maxCount) {
    await EmailLog.updateMany(
      { threadId: seed.threadId, userId: seed.userId },
      { $set: { nextFollowupAt: null } }
    )
    return
  }

  // 4) Limite mensal de follow-ups — se estourou, encerra definitivamente
  const remaining = remainingFollowupsForUser(user)
  if (remaining <= 0) {
    await EmailLog.updateMany(
      { threadId: seed.threadId, userId: seed.userId },
      { $set: { nextFollowupAt: null, stopReason: "monthly_followup_limit_reached" } }
    )
    return
  }

  // 4.1) Limite mensal total de e-mails — follow-up também conta
  const remainingEmails = remainingEmailsForUser(user)
  if (remainingEmails <= 0) {
    await EmailLog.updateMany(
      { threadId: seed.threadId, userId: seed.userId },
      { $set: { nextFollowupAt: null, stopReason: "monthly_email_limit_reached" } }
    )
    return
  }

  // 5) Autenticação Gmail + campos essenciais
  const refreshToken = user.google?.refreshToken
  const from = (user.google?.email || user.email || "").toLowerCase()
  const to = seed.to
  const subject = `Re: ${seed.subject || ""}`.trim()

  if (!refreshToken || !from || !to) {
    await EmailLog.updateMany(
      { threadId: seed.threadId, userId: seed.userId },
      { $set: { nextFollowupAt: null, stopReason: "missing_gmail_or_addresses" } }
    )
    return
  }

  const oauth2 = getOAuthClient()
  oauth2.setCredentials({ refresh_token: refreshToken })
  try {
    await oauth2.getAccessToken()
  } catch (e: any) {
    if (isInvalidGrant(e)) {
      await EmailLog.updateMany(
        { threadId: seed.threadId, userId: seed.userId },
        { $set: { nextFollowupAt: null, stopReason: "invalid_grant" } }
      )
      return
    }
    await EmailLog.updateOne(
      { _id: seed._id },
      { $set: { nextFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } }
    )
    return
  }

  // 6) Monta o follow-up (template) COM PLACEHOLDERS
  const newIndex = prevIndex + 1
  const fuTpl = Array.isArray((user as any).followupTemplates)
    ? (user as any).followupTemplates[newIndex - 1]
    : null

  // carregar brand pra pegar companyName e também pra tentar pegar o firstName daquele contato
  // seed.brandId vem do log inicial
  const brandDoc: any = seed.brandId ? await Brand.findById(seed.brandId).lean() : null
  const companyName = brandDoc?.name || ""

  // tentar achar info daquele destinatário dentro da brand (mesma lógica que vc faz no handler principal)
  const normalizedList = Array.isArray(brandDoc?.emailList)
    ? brandDoc.emailList.map((e: any) =>
        typeof e === "string"
          ? { email: e, pro: false }
          : { ...e, pro: !!e?.pro }
      )
    : []

  const infoByEmail = new Map<string, { firstname?: string; pro?: boolean }>(
    normalizedList
      .filter((e: any) => e?.email)
      .map((e: any) => [
        String(e.email).toLowerCase(),
        { firstname: e.firstname, pro: !!e.pro },
      ])
  )

  const info = infoByEmail.get(String(to).toLowerCase())
  const firstName =
    info?.firstname ||
    inferFirstNameFromEmail(to)

  // html base (fallback se não existir template custom)
  const rawHtml = fuTpl?.body?.trim()
    ? fuTpl.body
    : (
      `<p>Hi, {{firstName}}</p>
      <p></p>
      <p>I hope this message finds you well!</p>
      <p></p>
      <p>I wanted to follow up on my previous email to see if you had a chance to consider my proposal and the possibility of being included in your PR list. I understand how busy things can get and wanted to reiterate my enthusiasm for your brand. I'm truly excited about the potential of collaborating with {{companyName}} and bringing our shared vision to life.</p>
      <p></p>
      <p>Looking forward to hearing from you soon!</p>`
    )

  // aplica os placeholders AGORA
  const html = fillPlaceholders(rawHtml, {
    firstName,
    companyName,
  })

  // 6.1) Recuperar Message-Id do último envio pra encadear via In-Reply-To/References.
  // Prefere o messageId já persistido; cai pro fetch do Gmail só se não tiver.
  let inReplyTo: string | undefined
  let references: string | undefined
  const persistedMsgId = (last as any)?.messageId as string | null | undefined
  if (persistedMsgId) {
    inReplyTo = persistedMsgId
    references = persistedMsgId
  } else if (last?.idInGmail) {
    const msgIdHeader = await getSmtpMessageIdHeader(oauth2, last.idInGmail)
    if (msgIdHeader) {
      inReplyTo = msgIdHeader
      references = msgIdHeader
    }
  }

  // 6.2) Reply-To routing — pré-gera _id para usar como local-part.
  const REPLY_DOMAIN = (process.env.REPLY_DOMAIN || "").trim()
  const logId = new mongoose.Types.ObjectId()
  const replyTo = REPLY_DOMAIN ? `${logId.toString()}@${REPLY_DOMAIN}` : undefined

  // 7) Envia na mesma thread
  try {
    const { id: fuMsgId, threadId, messageId } = await sendHtmlEmail({
      auth: oauth2,
      from,
      to,
      subject,
      html,
      threadId: seed.threadId!, // manter encadeamento
      inReplyTo,
      references,
      replyTo,
    })

    // 8) Agenda próximo FU, se ainda couber
    const hasMore = newIndex < maxCount
    const next = hasMore ? dayjs().add(delayDays, "day").toDate() : null

    // 9) Cria o log do follow-up enviado
    await EmailLog.create({
      _id: logId,
      userId: user._id,
      brandId: seed.brandId,
      to,
      from,
      subject,
      status: "sent",
      idInGmail: fuMsgId,
      messageId: messageId || null,
      threadId,
      // threading/auditoria:
      replyToId: last?.idInGmail || null,

      isFollowup: true,
      followupIndex: newIndex,
      followupMax: maxCount,
      nextFollowupAt: next,
      replied: false,
      followupDelayDays: delayDays,
      createdAt: new Date(),
    })

    // 10) Atualiza contadores de follow-up do usuário
    const mk = getMonthKey()
    await User.updateOne(
      { _id: user._id },
      {
        $inc: {
          totalEmailsSent: 1,
          totalFollowupEmailsSent: 1,
          "emailUsage.sent": 1,
          "followupUsage.sent": 1,
        },
        $set: { "emailUsage.monthKey": mk, "followupUsage.monthKey": mk }
      }
    )
  } catch (e: any) {
    if (isInvalidGrant(e)) {
      await EmailLog.updateMany(
        { threadId: seed.threadId, userId: seed.userId },
        { $set: { nextFollowupAt: null, stopReason: "invalid_grant_on_send" } }
      )
      return
    }
    await EmailLog.updateOne(
      { _id: seed._id },
      { $set: { nextFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } }
    )
  }
}

// ---- Runner com lock atômico (evita duplicatas) ----
export async function runFollowupSender() {
  let processed = 0

  while (processed < MAX_CLAIMS_PER_RUN) {
    const seed = await EmailLog.findOneAndUpdate(
      {
        replied: false,
        threadId: { $ne: null },
        nextFollowupAt: { $ne: null, $lte: new Date() },
      },
      {
        $set: { nextFollowupAt: null }, // lock simples
      },
      {
        sort: { nextFollowupAt: 1 }, // prioridade para os mais antigos
        new: false,                  // retorna o doc ANTES de atualizar
      }
    )

    if (!seed) break // nada mais vencido

    try {
      await processOneSeed(seed)
    } catch (err) {
      console.error("[followupSender] erro:", err)
      await EmailLog.updateOne(
        { _id: seed._id },
        { $set: { nextFollowupAt: dayjs().add(RESCHEDULE_ON_ERROR_MINUTES, "minute").toDate() } }
      ).catch(() => {})
    }

    processed++
  }

  if (processed > 0) {
    console.log(`[followupSender] Processados ${processed} follow-up(s).`)
  }
}
