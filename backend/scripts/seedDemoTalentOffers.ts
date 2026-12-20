import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"
import { TalentRelationship } from "../src/models/talentRelationship.js"
import { TalentOffer } from "../src/models/talentOffer.js"

const DEMO_EMAIL = "demo@wecollably.com"
const SAMPLE_MARKER = "Demo Preview ·"
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000)

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") throw new Error(`Refusing to seed offers into ${mongoose.connection.name}`)
  const manager: any = await User.findOne({ email: DEMO_EMAIL }).select({ _id: 1 }).lean()
  if (!manager) throw new Error(`Demo manager ${DEMO_EMAIL} was not found`)
  const links: any[] = await TalentRelationship.find({ managerUserId: manager._id, status: "active" }).select({ creatorUserId: 1, _id: 1 }).lean()
  if (!links.length) throw new Error("Demo manager has no active Talent creators to attach offers to")

  const samples = [
    { kind: "paid", status: "pending", brandName: "Demo Preview · Solara Skin", title: "Summer Glow Reel Package", days: 8, gross: 1800 },
    { kind: "pr", status: "pending", brandName: "Demo Preview · Fern & Field", title: "Spring Wellness PR Box", days: 5 },
    { kind: "paid", status: "approved", brandName: "Demo Preview · Nori Studio", title: "Kitchen Essentials Video", days: -12, gross: 2400 },
    { kind: "pr", status: "approved", brandName: "Demo Preview · Atlas Active", title: "Training Set Product Seeding", days: -20 },
    { kind: "paid", status: "declined", brandName: "Demo Preview · Pixel Harbor", title: "Mobile Game Launch Package", days: -18, gross: 950 },
    { kind: "pr", status: "declined", brandName: "Demo Preview · Maison Lune", title: "Fragrance Discovery Box", days: -9 },
    { kind: "paid", status: "expired", brandName: "Demo Preview · Cinder Coffee", title: "Coffee Subscription Campaign", days: -2, gross: 1250 },
    { kind: "paid", status: "pending", brandName: "Demo Preview · Little Current", title: "Family Travel Story Set", days: 12, gross: 2100 },
    { kind: "pr", status: "pending", brandName: "Demo Preview · Terra House", title: "Home Refresh Product Mailer", days: 10 },
    { kind: "paid", status: "approved", brandName: "Demo Preview · Morrow Sound", title: "Wireless Audio Review", days: -6, gross: 3200 },
    { kind: "paid", status: "pending", brandName: "Demo Preview · Juniper Kitchen", title: "Everyday Cookware Campaign", days: 9, gross: 1650, productDeliveryDays: 24, productCarrier: "UPS" },
    { kind: "paid", status: "approved", brandName: "Demo Preview · Northstar Pets", title: "Smart Feeder Launch", days: -7, gross: 2100, productDeliveryDays: null, productNotes: "Product included; brand has not provided a delivery date yet." },
    { kind: "paid", status: "approved", brandName: "Demo Preview · Cedar & Coast", title: "Summer Tableware Story", days: -4, gross: 1450, productDeliveryDays: 8, productCarrier: "FedEx" },
  ] as const

  let created = 0
  for (const [index, sample] of samples.entries()) {
    const existing = await TalentOffer.exists({ managerUserId: manager._id, brandName: sample.brandName })
    if (existing) continue
    const link = links[index % links.length]
    const commission = sample.kind === "paid" ? Math.round(sample.gross * 20) / 100 : null
    const responseDueAt = day(sample.days)
    await TalentOffer.create({
      managerUserId: manager._id,
      creatorUserId: link.creatorUserId,
      relationshipId: link._id,
      kind: sample.kind,
      brandName: sample.brandName,
      title: sample.title,
      briefing: sample.kind === "paid"
        ? "Create an authentic short-form video introducing the product to your audience. The brand would like a clear product demonstration, creator-led storytelling, and one revision round."
        : "The brand is offering a complimentary product package for an honest creator review. No positive review is required; share your feedback and preferred posting approach with your manager.",
      deliverables: sample.kind === "paid" ? "1 Instagram Reel · 30–45 seconds · 30-day organic usage" : "1 product kit · optional Instagram Story set",
      grossAmount: sample.kind === "paid" ? sample.gross : null,
      currency: "USD",
      managerCommissionPercent: sample.kind === "paid" ? 20 : 0,
      managerCommissionAmount: commission,
      creatorNetAmount: commission == null ? null : Math.round((sample.gross - commission) * 100) / 100,
      status: sample.status,
      creatorDecisionAt: sample.status === "approved" || sample.status === "declined" ? day(sample.days + 2) : null,
      creatorDecisionNote: sample.status === "declined" ? "The creator is unavailable for this campaign window." : "",
      responseDueAt,
      expectedDeliveryAt: sample.kind === "pr" ? day(18) : ("productDeliveryDays" in sample && sample.productDeliveryDays != null ? day(sample.productDeliveryDays) : null),
      deliveryDateStatus: sample.kind === "pr" || ("productDeliveryDays" in sample && sample.productDeliveryDays != null) ? "provided" : "not_applicable",
      shippingCarrier: sample.kind === "pr" ? "USPS" : ("productCarrier" in sample ? sample.productCarrier : ""),
      trackingNumber: sample.status === "approved" && sample.kind === "pr" ? "DEMO-TRACK-2048" : "",
      trackingUrl: "",
      shippedAt: sample.status === "approved" && sample.kind === "pr" ? day(-3) : null,
      deliveryNotes: sample.status === "approved" && sample.kind === "pr" ? "Sample package marked as shipped." : ("productNotes" in sample ? sample.productNotes : ""),
      managerUpdateAt: day(sample.days),
    })
    created += 1
  }
  console.log(`Added ${created} demo campaign/PR offer(s) for ${DEMO_EMAIL}; existing matching samples were kept.`)
}

main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(async () => { await mongoose.disconnect() })
