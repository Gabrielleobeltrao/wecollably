import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { TalentManager } from "../src/models/talentManager.js"
import { TalentRelationship } from "../src/models/talentRelationship.js"
import { TalentTemplate } from "../src/models/talentTemplate.js"
import { User } from "../src/models/user.js"

const DEMO_MANAGER_EMAIL = "demo@wecollably.com"
const marker = "Demo · "

const sharedTemplates = [
  { name: "First introduction · lifestyle brand", type: "initial", subject: "A creator partnership idea for {{companyName}}", body: "<p>Hi {{firstName}},</p><p>I’m {{creatorName}}, a creator focused on {{niche}}. I’ve been following {{companyName}} and would love to explore a thoughtful collaboration that feels useful to my audience.</p><p>My Instagram is {{creatorInstagram}}. Would you be open to taking a look at a few ideas?</p><p>Best,<br>{{creatorName}}</p>" },
  { name: "First introduction · product story", type: "initial", subject: "Content idea for {{companyName}} × {{creatorName}}", body: "<p>Hello {{firstName}},</p><p>I create {{contentStyle}} content around {{niche}}, and I have an idea for showing how {{companyName}} fits naturally into my community’s routine.</p><p>If you’re currently exploring creator partnerships, I’d be glad to send a short concept and current audience details.</p><p>Thank you,<br>{{creatorName}}</p>" },
  { name: "Paid campaign · concise pitch", type: "initial", subject: "Paid creator campaign inquiry — {{creatorName}}", body: "<p>Hi {{firstName}},</p><p>I’m reaching out to ask whether {{companyName}} is planning paid creator campaigns in the coming months. My content focuses on {{niche}}, and I’d be happy to share a tailored concept, deliverables, and rates.</p><p>Instagram: {{creatorInstagram}}<br>TikTok: {{creatorTikTok}}</p><p>Best,<br>{{creatorName}}</p>" },
  { name: "Follow-up · gentle check-in", type: "followup", subject: "", body: "<p>Hi {{firstName}},</p><p>I wanted to follow up on my note about a possible collaboration with {{companyName}}. If there’s a better person to contact or a future campaign window, I’d appreciate being pointed in the right direction.</p><p>Best,<br>{{creatorName}}</p>" },
  { name: "Follow-up · add a content angle", type: "followup", subject: "", body: "<p>Hello {{firstName}},</p><p>One more idea for {{companyName}}: I could build the content around a practical, creator-led demonstration for my {{niche}} audience, with a clear callout of what makes the product useful.</p><p>Would that fit any upcoming campaigns?</p><p>Thanks,<br>{{creatorName}}</p>" },
  { name: "Opened · no reply · quick reminder", type: "opened_noreply", subject: "", body: "<p>Hi {{firstName}},</p><p>Just bringing my collaboration idea for {{companyName}} back to the top of your inbox. No rush if timing isn’t right; I’d be happy to reconnect when a suitable campaign comes up.</p><p>Best,<br>{{creatorName}}</p>" },
  { name: "Opened · no reply · close the loop", type: "opened_noreply", subject: "", body: "<p>Hello {{firstName}},</p><p>I’m checking once more in case my note got buried. If you’re not the right contact for creator partnerships at {{companyName}}, could you point me to the best person or inbox?</p><p>Thank you,<br>{{creatorName}}</p>" },
  { name: "Signature · professional", type: "signature", subject: "", body: "<p><strong>{{creatorName}}</strong><br>Creator · {{niche}}<br>Instagram: {{creatorInstagram}}<br>TikTok: {{creatorTikTok}}</p>" },
  { name: "Signature · short and social", type: "signature", subject: "", body: "<p>Best,<br><strong>{{creatorName}}</strong><br>{{creatorInstagram}} · {{creatorTikTok}}</p>" },
] as const

const creatorTemplates = [
  { name: "Personal pitch · creator intro", type: "initial", subject: "A tailored {{niche}} partnership for {{companyName}}", body: "<p>Hi {{firstName}},</p><p>I’m {{creatorName}} ({{creatorUsername}}), and I make {{contentStyle}} content about {{niche}}. I’d love to create a useful, natural introduction to {{companyName}} for my audience.</p><p>Would you be open to reviewing a short concept?</p><p>Best,<br>{{creatorName}}</p>" },
  { name: "Personal pitch · campaign inquiry", type: "initial", subject: "Creator campaign availability — {{creatorName}}", body: "<p>Hello {{firstName}},</p><p>Are you currently booking creators for {{companyName}}? My audience follows me for {{niche}} content, and I’d be glad to send a campaign idea with proposed deliverables.</p><p>Instagram: {{creatorInstagram}} · TikTok: {{creatorTikTok}}</p><p>Thanks,<br>{{creatorName}}</p>" },
  { name: "Personal follow-up · next step", type: "followup", subject: "", body: "<p>Hi {{firstName}},</p><p>I’m following up about {{companyName}}. If helpful, I can send a concise concept and audience snapshot for your team to review.</p><p>Best,<br>{{creatorName}}</p>" },
  { name: "Personal reminder · opened email", type: "opened_noreply", subject: "", body: "<p>Hello {{firstName}},</p><p>Checking in on the partnership note I sent to {{companyName}}. I’d be happy to adjust the concept around your current priorities.</p><p>Thank you,<br>{{creatorName}}</p>" },
  { name: "Personal signature · creator details", type: "signature", subject: "", body: "<p><strong>{{creatorName}}</strong><br>{{niche}} creator<br>{{creatorInstagram}}<br>{{creatorYouTube}}</p>" },
] as const

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") throw new Error(`Refusing to seed Talent templates into ${mongoose.connection.name}`)
  const manager: any = await User.findOne({ email: DEMO_MANAGER_EMAIL }).select({ _id: 1 }).lean()
  if (!manager) throw new Error(`Demo Talent manager ${DEMO_MANAGER_EMAIL} was not found`)
  const managerProfile = await TalentManager.findOne({ managerUserId: manager._id, status: "active" }).select({ _id: 1 }).lean()
  if (!managerProfile) throw new Error("The demo account is not an active Talent manager")
  const links: any[] = await TalentRelationship.find({ managerUserId: manager._id, status: "active" }).select({ creatorUserId: 1 }).lean()
  if (!links.length) throw new Error("The demo manager has no active Talent creators to attach templates to")

  let created = 0
  const createIfMissing = async (input: { name: string; type: string; signatureKey: string; subject: string; body: string; availableToAll: boolean; creatorUserIds: any[] }) => {
    const name = `${marker}${input.name}`
    const exists = await TalentTemplate.exists({ managerUserId: manager._id, name })
    if (exists) return
    await TalentTemplate.create({ managerUserId: manager._id, ...input, name })
    created += 1
  }
  for (const template of sharedTemplates) {
    await createIfMissing({ ...template, name: template.name, signatureKey: template.type === "signature" ? template.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") : "", availableToAll: true, creatorUserIds: [] })
  }
  for (const link of links) {
    const creator: any = await User.findById(link.creatorUserId).select({ firstName: 1, lastName: 1, username: 1 }).lean()
    const shortName = [creator?.firstName, creator?.lastName].filter(Boolean).join(" ").trim() || `Creator ${String(link.creatorUserId).slice(-5)}`
    const identity = String(creator?.username || link.creatorUserId).replace(/^@/, "")
    for (const template of creatorTemplates) {
      await createIfMissing({
        ...template,
        name: `${shortName} · ${template.name}`,
        signatureKey: template.type === "signature" ? `${identity}_creator_signature`.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60) : "",
        availableToAll: false,
        creatorUserIds: [link.creatorUserId],
      })
    }
  }
  console.log(`Added ${created} demo Talent templates for ${DEMO_MANAGER_EMAIL}; kept existing demo templates.`)
}

main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(async () => { await mongoose.disconnect() })
