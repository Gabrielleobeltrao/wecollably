import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { CreatorPlannerItem } from "../src/models/creatorPlannerItem.js"
import { User } from "../src/models/user.js"

const SEED_ID = "wecollably-creator-planner-demo-v1"
const DEMO_EMAIL = "demo@wecollably.com"
const mode = process.argv.includes("--apply") ? "apply" : process.argv.includes("--remove") ? "remove" : process.argv.includes("--dry-run") ? "dry-run" : ""
const now = new Date()
const offsetDate = (offset: number, hour = 12) => {
  const value = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset, hour, 0, 0))
  return value
}
const day = (offset: number) => offsetDate(offset).toISOString().slice(0, 10)
const at = (offset: number, hour: number) => offsetDate(offset, hour)
const key = (part: string) => `${SEED_ID}:${part}`

async function main() {
  if (process.env.NODE_ENV !== "development") throw new Error("Refusing Creator Planner demo seed: NODE_ENV must be development.")
  if (!mode) throw new Error("Choose one mode: --dry-run, --apply, or --remove.")
  await connectDB()
  try {
    if (mongoose.connection.name !== "wecollably_dev") throw new Error(`Refusing Creator Planner demo seed for database ${mongoose.connection.name}.`)
    const demo: any = await User.findOne({ email: DEMO_EMAIL }).select({ _id: 1, role: 1 }).lean()
    if (!demo) throw new Error(`Demo account ${DEMO_EMAIL} was not found in wecollably_dev.`)
    if (!["creator", "adm", "influencer"].includes(String(demo.role || "").toLowerCase())) throw new Error(`Demo account ${DEMO_EMAIL} does not own a Creator workspace.`)

    const collaborationRows = [
      { seedPart: "collaboration-skincare", type: "collaboration", title: "Demo · Grove Beauty spring routine", status: "In progress", dueDate: day(5), brandName: "Grove Beauty (demo brand)", modality: "paid", amountMinor: 145000, currency: "USD", checklist: [{ id: "brief", title: "Approve campaign brief", dueDate: day(1), completed: true }, { id: "reel", title: "Deliver routine reel", dueDate: day(5), completed: false }, { id: "story", title: "Share story frames", dueDate: day(8), completed: false }] },
      { seedPart: "collaboration-home", type: "collaboration", title: "Demo · Northstar home edit", status: "Completed", dueDate: day(-18), brandName: "Northstar Home (demo brand)", modality: "gifted", checklist: [{ id: "unbox", title: "Film unboxing", dueDate: day(-21), completed: true }, { id: "publish", title: "Publish room refresh", dueDate: day(-18), completed: true }] },
    ] as const

    const rows: Array<Record<string, unknown> & { seedPart: string; collaborationPart?: string }> = [
      ...collaborationRows.map((row) => ({ ...row, seedPart: row.seedPart })),
      { seedPart: "task-brief", type: "task", title: "Demo · Review spring campaign brief", status: "In progress", dueDate: day(0), priority: "high", checklist: [{ id: "claims", title: "Check product claims", dueDate: day(0), completed: true }, { id: "shot-list", title: "Prepare shot list", dueDate: day(1), completed: false }] },
      { seedPart: "task-followup", type: "task", title: "Demo · Send creator rate card", status: "To do", dueDate: day(4), priority: "normal", collaborationPart: "collaboration-skincare" },
      { seedPart: "task-past", type: "task", title: "Demo · Archive last month’s campaign assets", status: "Done", dueDate: day(-12), priority: "low", checklist: [{ id: "archive", title: "Move final exports to archive", dueDate: day(-12), completed: true }] },
      { seedPart: "pr-serum", type: "pr", title: "Demo · Grove Beauty creator mailer", status: "In transit", dueDate: day(1), brandName: "Grove Beauty (demo brand)", product: "Daily hydration set", trackingNumber: "DEMO-GB-2048", trackingUrl: "https://tracking.example.invalid/demo/GB-2048", collaborationPart: "collaboration-skincare" },
      { seedPart: "pr-lamp", type: "pr", title: "Demo · Northstar desk lamp", status: "Received", dueDate: day(-7), receivedAt: day(-6), brandName: "Northstar Home (demo brand)", product: "Studio desk lamp", trackingNumber: "DEMO-NH-1031", collaborationPart: "collaboration-home" },
      { seedPart: "content-reel", type: "content", title: "Demo · Five minute evening routine", status: "Scheduled", dueDate: day(3), platform: "Instagram", format: "Reel", brandName: "Grove Beauty (demo brand)", collaborationPart: "collaboration-skincare", notes: "Fictional demo outline: routine steps, texture close-ups, and a simple wrap-up." },
      { seedPart: "content-room", type: "content", title: "Demo · Calm desk setup tour", status: "Published", dueDate: day(-16), publishedAt: day(-16), publishedUrl: "https://example.invalid/demo/desk-tour", platform: "YouTube", format: "Short", brandName: "Northstar Home (demo brand)", collaborationPart: "collaboration-home" },
      { seedPart: "payment-pending", type: "payment", title: "Demo · Grove Beauty campaign balance", status: "Pending", dueDate: day(6), amountMinor: 72500, currency: "USD", brandName: "Grove Beauty (demo brand)", collaborationPart: "collaboration-skincare", notes: "Fictional amount for the development demo." },
      { seedPart: "payment-paid", type: "payment", title: "Demo · Northstar Home creator fee", status: "Paid", dueDate: day(-17), paidAt: day(-17), amountMinor: 48000, currency: "EUR", brandName: "Northstar Home (demo brand)", collaborationPart: "collaboration-home" },
      { seedPart: "event-past", type: "event", title: "Demo · Creator planning session", status: "Completed", dueDate: day(-5), startAt: at(-5, 15), endAt: at(-5, 16), timezone: "America/New_York", eventKind: "professional" },
      { seedPart: "event-today", type: "event", title: "Demo · Product filming block", status: "Planned", dueDate: day(0), startAt: at(0, 14), endAt: at(0, 16), timezone: "America/New_York", eventKind: "professional", collaborationPart: "collaboration-skincare" },
      { seedPart: "event-future", type: "event", title: "Demo · Weekend reset", status: "Planned", dueDate: day(9), startAt: at(9, 10), endAt: at(9, 11), timezone: "America/New_York", eventKind: "personal" },
    ]

    if (mode === "remove") {
      const result = await CreatorPlannerItem.deleteMany({ userId: demo._id, demoSeedKey: { $regex: `^${SEED_ID}:` } })
      console.log(`Removed ${result.deletedCount || 0} Creator Planner demo records for ${DEMO_EMAIL}.`)
      return
    }

    const collaborationIds = new Map<string, mongoose.Types.ObjectId>()
    let created = 0
    let kept = 0
    for (const row of rows) {
      const seedKey = key(row.seedPart)
      const existing: any = await CreatorPlannerItem.findOne({ demoSeedKey: seedKey }).select("_id userId").lean()
      if (existing) {
        if (String(existing.userId) !== String(demo._id)) throw new Error(`Seed marker ${row.seedPart} belongs to a different user; refusing to continue.`)
        kept += 1
        if (row.type === "collaboration") collaborationIds.set(row.seedPart, existing._id)
        continue
      }
      if (mode === "dry-run") {
        created += 1
        if (row.type === "collaboration") collaborationIds.set(row.seedPart, new mongoose.Types.ObjectId())
        continue
      }
      const { seedPart, collaborationPart, ...fields } = row
      const collaborationId = collaborationPart ? collaborationIds.get(collaborationPart) : undefined
      if (collaborationPart && !collaborationId) throw new Error(`Missing seeded collaboration ${collaborationPart}.`)
      const createdItem: any = await CreatorPlannerItem.create({ ...fields, userId: demo._id, demoSeedKey: seedKey, ...(collaborationId ? { collaborationId } : {}) })
      if (row.type === "collaboration") collaborationIds.set(seedPart, createdItem._id)
      created += 1
    }

    console.log(`${mode === "dry-run" ? "Would create" : "Created"} ${created} Creator Planner demo records; kept ${kept} existing marked records for ${DEMO_EMAIL}.`)
  } finally {
    await mongoose.disconnect()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Creator Planner demo seed failed.")
  process.exitCode = 1
})
