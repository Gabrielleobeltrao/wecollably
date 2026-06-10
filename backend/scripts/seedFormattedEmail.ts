// Cria uma conversa de demo no inbox do usuário `demo@wecollably.com` com:
//   - Outbound inicial (pitch curtinho, HTML formatado)
//   - Inbound reply rico: imagens, headings, CTA, "attachments" (cards PDF/ZIP
//     estilizados dentro do HTML — não são arquivos reais, só visual demo).
//
// Uso:
//   npx tsx scripts/seedFormattedEmail.ts            → dry run
//   npx tsx scripts/seedFormattedEmail.ts --apply    → cria de verdade
//
// Re-rodar com --apply gera uma nova conversa cada vez (não deduplica).

import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"
import { Brand } from "../src/models/brand.js"
import { Conversation } from "../src/models/conversation.js"
import { Message } from "../src/models/message.js"
import { uploadAttachment } from "../src/services/attachmentStorage.js"

const APPLY = process.argv.includes("--apply")
const DEMO_EMAIL = "demo@wecollably.com"

const OUTBOUND_HTML = `
<p>Hi Aurora team,</p>
<p>I'm <strong>Sofia</strong> — content creator focused on <em>sustainable beauty</em> reaching 110k engaged followers across Instagram and TikTok.</p>
<p>I've been a fan of your <strong>Glow Serum</strong> for months and would love to put together a 3-piece content campaign featuring the brand. Quick deck attached with rates + previous brand collabs.</p>
<p>Open to a 15min chat this week?</p>
<p>Best,<br/>Sofia</p>
`

// Reply rico — esse é o que vai mostrar como o sistema renderiza HTML real
// de marca. Imagens via Unsplash (CDN público), botões CTA, lista, "attachments"
// estilizados dentro do HTML.
const INBOUND_HTML = `
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 100%; color: #1f2937;">

  <img src="https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&q=80" alt="Aurora collab"
       style="width:100%; height:auto; border-radius:12px; margin-bottom:16px;" />

  <h2 style="font-size: 22px; font-weight: 700; color: #2f2b54; margin: 0 0 8px;">
    Hi Sofia — let's do this!
  </h2>

  <p style="font-size: 14px; line-height: 1.6; margin: 0 0 14px;">
    Loved your deck and your last campaign with <strong>Glossier</strong> — your aesthetic is exactly what we're looking for our summer launch.
  </p>

  <p style="font-size: 14px; line-height: 1.6; margin: 0 0 14px;">
    We'd like to move forward with the <strong>3-piece campaign</strong>. Here's what we're proposing:
  </p>

  <ul style="font-size: 14px; line-height: 1.8; margin: 0 0 18px; padding-left: 20px; color: #374151;">
    <li>1× Instagram Reel featuring the Glow Serum (60s)</li>
    <li>1× TikTok GRWM with brand mention</li>
    <li>3× Instagram Stories (sequence) — swipe-up to product page</li>
  </ul>

  <div style="background: linear-gradient(135deg, #fff1f8 0%, #f0eaff 100%); border-radius: 14px; padding: 18px; margin: 0 0 20px;">
    <p style="margin: 0 0 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #6f6aa1;">
      Proposed Fee
    </p>
    <p style="margin: 0; font-size: 28px; font-weight: 700; color: #2f2b54;">
      $4,500 USD
    </p>
    <p style="margin: 4px 0 0; font-size: 12px; color: #64748b;">
      Includes usage rights for 6 months across our paid social.
    </p>
  </div>

  <div style="margin: 0 0 20px;">
    <a href="#" style="display: inline-block; background: linear-gradient(to right, #f59e0b, #ec4899); color: white; padding: 12px 24px; border-radius: 999px; text-decoration: none; font-weight: 700; font-size: 14px;">
      Review & sign contract →
    </a>
  </div>

  <h3 style="font-size: 14px; font-weight: 700; color: #2f2b54; margin: 24px 0 10px; text-transform: uppercase; letter-spacing: 0.5px;">
    Product details
  </h3>

  <table style="width: 100%; border-collapse: collapse; margin: 0 0 18px;">
    <tr>
      <td style="padding: 10px 0; border-bottom: 1px solid #e6e8ec; font-size: 13px; color: #64748b;">Product</td>
      <td style="padding: 10px 0; border-bottom: 1px solid #e6e8ec; font-size: 13px; color: #2f2b54; font-weight: 600; text-align: right;">Glow Serum 30ml</td>
    </tr>
    <tr>
      <td style="padding: 10px 0; border-bottom: 1px solid #e6e8ec; font-size: 13px; color: #64748b;">Launch date</td>
      <td style="padding: 10px 0; border-bottom: 1px solid #e6e8ec; font-size: 13px; color: #2f2b54; font-weight: 600; text-align: right;">July 18, 2026</td>
    </tr>
    <tr>
      <td style="padding: 10px 0; border-bottom: 1px solid #e6e8ec; font-size: 13px; color: #64748b;">Content deadline</td>
      <td style="padding: 10px 0; border-bottom: 1px solid #e6e8ec; font-size: 13px; color: #2f2b54; font-weight: 600; text-align: right;">July 10, 2026</td>
    </tr>
    <tr>
      <td style="padding: 10px 0; font-size: 13px; color: #64748b;">Brief contact</td>
      <td style="padding: 10px 0; font-size: 13px; color: #2f2b54; font-weight: 600; text-align: right;">jess@auroraskin.com</td>
    </tr>
  </table>

  <h3 style="font-size: 14px; font-weight: 700; color: #2f2b54; margin: 24px 0 10px; text-transform: uppercase; letter-spacing: 0.5px;">
    Attached
  </h3>

  <div style="display: block;">
    <!-- Attachment card 1 — Brief PDF -->
    <div style="display: flex; align-items: center; gap: 12px; border: 1px solid #e6e8ec; border-radius: 12px; padding: 12px; margin-bottom: 10px;">
      <div style="width: 36px; height: 44px; background: linear-gradient(135deg, #ef4444, #f97316); border-radius: 6px; display: flex; align-items: center; justify-content: center; color: white; font-weight: 700; font-size: 10px; flex-shrink: 0;">PDF</div>
      <div style="flex: 1;">
        <div style="font-size: 13px; font-weight: 600; color: #2f2b54;">Aurora_Summer_Brief.pdf</div>
        <div style="font-size: 11px; color: #98a2b3;">2.4 MB · brand guidelines + shot list</div>
      </div>
    </div>

    <!-- Attachment card 2 — Contract -->
    <div style="display: flex; align-items: center; gap: 12px; border: 1px solid #e6e8ec; border-radius: 12px; padding: 12px; margin-bottom: 10px;">
      <div style="width: 36px; height: 44px; background: linear-gradient(135deg, #3b82f6, #06b6d4); border-radius: 6px; display: flex; align-items: center; justify-content: center; color: white; font-weight: 700; font-size: 9px; flex-shrink: 0;">DOCX</div>
      <div style="flex: 1;">
        <div style="font-size: 13px; font-weight: 600; color: #2f2b54;">Influencer_Agreement_v3.docx</div>
        <div style="font-size: 11px; color: #98a2b3;">86 KB · pre-filled, ready to sign</div>
      </div>
    </div>

    <!-- Attachment card 3 — Reference imgs ZIP -->
    <div style="display: flex; align-items: center; gap: 12px; border: 1px solid #e6e8ec; border-radius: 12px; padding: 12px;">
      <div style="width: 36px; height: 44px; background: linear-gradient(135deg, #8b5cf6, #ec4899); border-radius: 6px; display: flex; align-items: center; justify-content: center; color: white; font-weight: 700; font-size: 10px; flex-shrink: 0;">ZIP</div>
      <div style="flex: 1;">
        <div style="font-size: 13px; font-weight: 600; color: #2f2b54;">Reference_Visuals.zip</div>
        <div style="font-size: 11px; color: #98a2b3;">18.2 MB · mood board + product cutouts</div>
      </div>
    </div>
  </div>

  <h3 style="font-size: 14px; font-weight: 700; color: #2f2b54; margin: 28px 0 12px; text-transform: uppercase; letter-spacing: 0.5px;">
    Moodboard preview
  </h3>

  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 0 0 20px;">
    <img src="https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=400&q=80" alt="Mood 1" style="width: 100%; height: 180px; object-fit: cover; border-radius: 10px;" />
    <img src="https://images.unsplash.com/photo-1571781926291-c477ebfd024b?w=400&q=80" alt="Mood 2" style="width: 100%; height: 180px; object-fit: cover; border-radius: 10px;" />
  </div>

  <p style="font-size: 14px; line-height: 1.6; margin: 18px 0 14px;">
    Let me know what you think! Can hop on a quick call Thursday 2pm PST if helpful.
  </p>

  <p style="font-size: 14px; line-height: 1.6; margin: 0;">
    Cheers,<br/>
    <strong>Jess Chen</strong><br/>
    <span style="color: #64748b;">Partnerships Lead · Aurora Skin Co.</span>
  </p>

  <hr style="border: none; border-top: 1px solid #e6e8ec; margin: 24px 0;" />

  <div style="display: flex; align-items: center; gap: 10px;">
    <img src="https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?w=80&q=80" alt="Aurora" style="width: 36px; height: 36px; border-radius: 18px; object-fit: cover;" />
    <div>
      <div style="font-size: 12px; font-weight: 700; color: #2f2b54;">Aurora Skin Co.</div>
      <a href="https://auroraskin.com" style="font-size: 11px; color: #6f6aa1; text-decoration: none;">auroraskin.com</a>
    </div>
  </div>
</div>
`

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`SAFETY ABORT: connected to "${mongoose.connection.name}" — esperado "wecollably_dev"`)
  }
  console.log(`✓ connected to ${mongoose.connection.name}`)

  const user = await User.findOne({ email: DEMO_EMAIL }).lean() as any
  if (!user) throw new Error(`demo user ${DEMO_EMAIL} not found`)
  console.log(`✓ user: ${user.email} (${user._id})`)

  // Acha uma brand do user pra prender a conversa (qualquer brand serve)
  const brand = await Brand.findOne({}).lean() as any
  if (!brand) throw new Error("nenhuma brand encontrada — rode seed de brands antes")
  console.log(`✓ brand: ${brand.name} (${brand._id})`)

  const brandEmail = brand.emailList?.[0]?.email || "jess@auroraskin.com"
  const subject = "Aurora Skin × Sofia — Summer Glow Series"

  if (!APPLY) {
    console.log("\n[dry-run] — passe --apply pra criar")
    console.log(`  conversation: { brand: ${brand.name}, subject: "${subject}" }`)
    console.log(`  → 1 outbound message (your pitch, ${OUTBOUND_HTML.length} bytes html)`)
    console.log(`  → 1 inbound reply (brand reply, ${INBOUND_HTML.length} bytes html)`)
    return
  }

  const now = new Date()
  const fromAddress = `${user.firstName?.toLowerCase?.() || "sofia"}@${process.env.MAIL_FROM_DOMAIN || "wecollably.com"}`
  const replyAddress = `r-${Math.random().toString(36).slice(2, 12)}@${process.env.MAIL_FROM_DOMAIN || "wecollably.com"}`

  const conv = await Conversation.create({
    userId: user._id,
    brandId: brand._id,
    brandEmail,
    replyAddress,
    subject,
    status: "replied",
    unreadCount: 1,
    lastDirection: "inbound",
    lastMessageAt: now,
    lastPreview: "Loved your deck and your last campaign with Glossier — your aesthetic is exactly...",
  })
  console.log(`✓ conversation created: ${conv._id}`)

  // 1) Outbound — pitch inicial (2 horas atrás)
  await Message.create({
    conversationId: conv._id,
    userId: user._id,
    direction: "outbound",
    fromAddress,
    fromName: user.firstName || "Sofia",
    toAddress: brandEmail,
    subject,
    html: OUTBOUND_HTML,
    text: "Hi Aurora team, I'm Sofia — content creator focused on sustainable beauty…",
    status: "delivered",
    provider: "resend",
    firstOpenAt: new Date(now.getTime() - 90 * 60 * 1000), // aberto 90min atrás
    openEvents: [{ at: new Date(now.getTime() - 90 * 60 * 1000), ip: "203.0.113.42", ua: "Mozilla/5.0" }],
    createdAt: new Date(now.getTime() - 2 * 60 * 60 * 1000), // 2h atrás
    updatedAt: new Date(now.getTime() - 90 * 60 * 1000),
  })
  console.log("✓ outbound message inserted")

  // 2) Inbound — reply rico da brand (agora), com 3 anexos:
  //    - 1 baixável real (mini PDF placeholder gerado aqui)
  //    - 2 sem download (metadata-only, simulando legado)
  const inboundMsg = await Message.create({
    conversationId: conv._id,
    userId: user._id,
    direction: "inbound",
    fromAddress: brandEmail,
    fromName: "Jess Chen",
    toAddress: replyAddress,
    subject: `Re: ${subject}`,
    html: INBOUND_HTML,
    text: "Hi Sofia — let's do this! Loved your deck and your last campaign...",
    status: "received",
    provider: "postmark",
    createdAt: now,
    updatedAt: now,
  })

  // PDF minimalista válido (mostra "Aurora Brief — Demo" se baixar)
  const briefPdf = Buffer.from(
    "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n" +
    "2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n" +
    "4 0 obj<</Length 58>>stream\nBT /F1 20 Tf 50 80 Td (Aurora Brief - Demo) Tj ET\nendstream endobj\n" +
    "5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n" +
    "xref\n0 6\n0000000000 65535 f\n0000000010 00000 n\n0000000053 00000 n\n0000000100 00000 n\n0000000200 00000 n\n0000000280 00000 n\n" +
    "trailer<</Size 6/Root 1 0 R>>\nstartxref\n340\n%%EOF\n"
  )

  const briefGridfsId = await uploadAttachment({
    buffer: briefPdf,
    filename: "Aurora_Summer_Brief.pdf",
    contentType: "application/pdf",
    userId: String(user._id),
    messageId: String(inboundMsg._id),
  })

  await Message.updateOne(
    { _id: inboundMsg._id },
    {
      $set: {
        attachments: [
          { filename: "Aurora_Summer_Brief.pdf",       size: briefPdf.length, contentType: "application/pdf", gridfsId: briefGridfsId },
          { filename: "Influencer_Agreement_v3.docx",  size: 87_654,          contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", gridfsId: null },
          { filename: "Reference_Visuals.zip",         size: 19_092_582,      contentType: "application/zip", gridfsId: null },
        ],
      },
    },
  )
  console.log(`✓ inbound message inserted with 3 attachments (1 downloadable real PDF in GridFS)`)

  // Flip hasAttachments flag na conversa
  await Conversation.updateOne({ _id: conv._id }, { $set: { hasAttachments: true } })

  console.log("\n✅ seeded. Abra o inbox do demo user e procure a conversa nova.")
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1 })
  .finally(() => mongoose.disconnect())
