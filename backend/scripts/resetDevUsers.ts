import "dotenv/config"
import crypto from "crypto"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"
import { MarketingSend, MarketingCampaign, EmailTrigger } from "../src/models/marketing.js"
import { EmailLog } from "../src/models/emailLog.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"
import { Campaign } from "../src/models/campaign.js"
import { AiUsageLog } from "../src/models/aiUsageLog.js"

/**
 * Reset do _dev — apaga TODOS os users exceto:
 *   • demo@wecollably.com   (conta demo do gabriel)
 *   • role === "Adm"        (admins, pra continuar logando)
 *
 * Depois cria N usuários fictícios com domínio @dev-test.local (RFC 6761:
 * .test é reservado, sem MX real — então mesmo se algo disparar email não
 * vai pra inbox de ninguém). Distribuição variada de plans/verified/TZ/
 * signupDate/firstReplyAt/emailUsage pra cobrir os 6 triggers do dashboard.
 *
 * Idempotente: re-rodar limpa o estado anterior e re-popula.
 *
 * Roda: cd backend && npx tsx scripts/resetDevUsers.ts
 */

const FAKE_DOMAIN = "dev-test.local"   // RFC 6761 .test — sem MX real
const NUM_FAKE_USERS = 30

const FIRST_NAMES = [
  "Alice", "Bruno", "Camila", "Diego", "Elena", "Felipe", "Gabriela", "Henrique",
  "Iris", "João", "Karen", "Lucas", "Mariana", "Nicolas", "Olivia", "Pedro",
  "Quésia", "Rafael", "Sofia", "Thiago", "Ursula", "Vinicius", "Wanda", "Xavier",
  "Yara", "Zé", "Aurora", "Bento", "Clara", "Davi",
]
const LAST_NAMES = [
  "Silva", "Santos", "Oliveira", "Souza", "Pereira", "Costa", "Rodrigues",
  "Almeida", "Nascimento", "Carvalho", "Lima", "Gomes", "Ribeiro", "Martins",
  "Araújo", "Melo", "Barbosa", "Cardoso", "Teixeira", "Ferreira",
]
const PLANS: Array<"free" | "pro" | "plus" | "max"> = ["free", "free", "free", "pro", "pro", "plus", "max"]
const TIMEZONES = [
  "America/Sao_Paulo", "America/New_York", "America/Los_Angeles",
  "Europe/London", "Europe/Lisbon", "Europe/Berlin",
  "Asia/Tokyo", "Australia/Sydney", null, null,  // alguns sem TZ pra exercitar fallback
]
const NICHES = [
  "Beauty", "Fitness", "Lifestyle", "Tech", "Food", "Travel", "Fashion",
  "Gaming", "Music", "Wellness",
]

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function daysAgo(d: number): Date {
  return new Date(Date.now() - d * 86_400_000)
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`Refusing — connected to ${mongoose.connection.name}`)
  }

  // ===== Identifica users a preservar =====
  const preserved: any[] = await User.find({
    $or: [
      { email: "demo@wecollably.com" },
      { role: "Adm" },
    ],
  }).select("_id email role").lean()
  const preservedIds = preserved.map(u => u._id)
  console.log(`Preserving ${preserved.length} user(s):`)
  for (const u of preserved) console.log(`  • ${u.email} (${u.role})`)

  // ===== Apaga users não-preservados =====
  const before = await User.countDocuments({})
  const toDelete = await User.find({ _id: { $nin: preservedIds } }).select("_id").lean()
  const idsToDelete = toDelete.map(u => u._id)
  console.log(`\nDeleting ${idsToDelete.length} non-preserved users (was ${before} total)…`)

  // Cleanup das collections que referenciam users deletados pra evitar dangling FKs.
  // (Conversations/Messages/EmailLogs/Campaigns/AiUsageLogs/MarketingSends do user
  // deletado ficam órfãos sem isso.)
  const [convDel, msgDel, logDel, campDel, aiDel, mktDel] = await Promise.all([
    Conversation.deleteMany({ userId: { $in: idsToDelete } }),
    Message.deleteMany({ userId: { $in: idsToDelete } }),
    EmailLog.deleteMany({ userId: { $in: idsToDelete } }),
    Campaign.deleteMany({ userId: { $in: idsToDelete } }),
    AiUsageLog.deleteMany({ userId: { $in: idsToDelete } }),
    MarketingSend.deleteMany({ userId: { $in: idsToDelete } }),
  ])
  await User.deleteMany({ _id: { $in: idsToDelete } })
  console.log(`✓ Deleted ${idsToDelete.length} users + ` +
    `${convDel.deletedCount} convs, ${msgDel.deletedCount} msgs, ${logDel.deletedCount} email logs, ` +
    `${campDel.deletedCount} campaigns, ${aiDel.deletedCount} ai logs, ${mktDel.deletedCount} mkt sends`)

  // Reset stats de marketing — recipientes/clicks/etc. ficaram zoados depois do delete
  await MarketingCampaign.updateMany({}, {
    $set: {
      "stats.recipients": 0, "stats.sent": 0, "stats.failed": 0,
      "stats.skippedOptOut": 0, "stats.opened": 0, "stats.bounced": 0,
      "stats.unsubscribed": 0, "stats.clicked": 0,
    },
  })
  await EmailTrigger.updateMany({}, {
    $set: {
      "stats.totalSent": 0, "stats.totalOpened": 0, "stats.totalClicked": 0,
      "stats.lastRunAt": null,
    },
  })
  console.log("✓ Reset marketing stats")

  // ===== Cria N users fictícios =====
  console.log(`\nCreating ${NUM_FAKE_USERS} fictitious users with @${FAKE_DOMAIN}…`)
  const fakeUsers: any[] = []
  const now = new Date()
  for (let i = 0; i < NUM_FAKE_USERS; i++) {
    const first = pick(FIRST_NAMES)
    const last = pick(LAST_NAMES)
    const slug = `${first}.${last}.${i}`.toLowerCase().replace(/[^a-z0-9.]/g, "")
    const email = `${slug}@${FAKE_DOMAIN}`
    const plan = pick(PLANS)
    const tz = pick(TIMEZONES)

    // Distribuição pra cobrir todos os triggers:
    //   1d signup, sem send: signupDaysAgo ∈ [1..3], totalEmailsSent === 0
    //   3d signup, sem verify: signupDaysAgo ∈ [3..7], emailVerified false
    //   2d signup, sem template: idx % 5 === 0
    //   80% quota: idx % 7 === 0, força emailUsage near limit
    //   14d verify sem send: signupDaysAgo ∈ [14..30], verified, no send
    //   first reply: idx % 6 === 0
    const signupDaysAgo = (i % 10) + 1  // 1..10 dias
    const createdAt = daysAgo(signupDaysAgo)
    const emailVerified = i % 4 !== 0  // ~75% verificados
    const hasTemplate = i % 5 !== 0    // ~80% têm template
    const totalEmailsSent =
      i % 6 === 0 ? 0 :                      // alguns sem nenhum send (cobre signup_no_send)
      Math.floor(Math.random() * 12)         // outros até 12 sends acumulados
    const firstReplyAt = i % 6 === 0 && i !== 0 ? daysAgo(Math.floor(Math.random() * 5)) : null

    // emailUsage near limit pra exercitar quota_near_limit
    const planLimit = plan === "free" ? 15 : plan === "pro" ? 100 : plan === "plus" ? 300 : 700
    const isQuotaHeavy = i % 7 === 0
    const monthSent = isQuotaHeavy
      ? Math.floor(planLimit * (0.8 + Math.random() * 0.15))   // 80-95%
      : Math.floor(planLimit * Math.random() * 0.5)            // <50%

    fakeUsers.push({
      firstName: first,
      lastName:  last,
      email,
      emailVerified,
      role: "Influencer",
      plan,
      timezone: tz,
      status: "active",
      // Marketing flags: ~10% opt-out pra exercitar skippedOptOut
      marketingEmailsOptOut: i % 10 === 0,
      // Token estável pra teste de unsub
      unsubscribeToken: crypto.randomBytes(16).toString("hex"),
      firstReplyAt,
      totalEmailsSent,
      emailUsage: { monthKey: monthKey(now), sent: monthSent },
      followupUsage: { monthKey: monthKey(now), sent: 0 },
      aiCreditsUsage: { monthKey: monthKey(now), used: Math.floor(Math.random() * 5) },
      creatorProfile: {
        niche: pick(NICHES),
        contentStyle: "GRWM, hauls, lifestyle vlogs",
        bio: `${first} — content creator focused on ${pick(NICHES).toLowerCase()}.`,
        languages: ["English", "Portuguese"],
      },
      templates: hasTemplate ? [{
        name:  "First pitch",
        title: "Quick collab idea",
        body:  "<p>Hey {{firstName}}, love what you're doing — wanted to share a quick pitch.</p>",
        type:  "initial",
      }] : [],
      // passwordHash deliberadamente null — esses são test accounts via better-auth
      // social/email só. Se alguém precisar logar como demo creator, faz pelo
      // demo@wecollably.com (esse fica preservado).
      createdAt,
      updatedAt: createdAt,
    })
  }

  // insertMany respeitando timestamps customizados
  await User.insertMany(fakeUsers, { lean: true })
  console.log(`✓ Created ${NUM_FAKE_USERS} fictitious users @${FAKE_DOMAIN}`)

  // Quick sanity check
  const counts = await Promise.all([
    User.countDocuments({}),
    User.countDocuments({ emailVerified: true }),
    User.countDocuments({ plan: "free" }),
    User.countDocuments({ plan: "pro" }),
    User.countDocuments({ plan: "plus" }),
    User.countDocuments({ plan: "max" }),
    User.countDocuments({ marketingEmailsOptOut: true }),
    User.countDocuments({ firstReplyAt: { $ne: null } }),
  ])
  console.log(`\nFinal user state: ${counts[0]} total — ` +
    `${counts[1]} verified, ${counts[2]} free / ${counts[3]} pro / ${counts[4]} plus / ${counts[5]} max, ` +
    `${counts[6]} opted-out, ${counts[7]} with firstReply`)

  await mongoose.disconnect()
  console.log("\nDone. Run scripts/seedMarketingDemo.ts next to re-seed marketing data against these users.")
}

main().catch(e => { console.error(e); process.exit(1) })
