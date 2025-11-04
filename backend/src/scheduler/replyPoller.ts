// import { google } from "googleapis"
// import { User } from "../models/user.js"
// import { EmailLog } from "../models/emailLog.js"

// function getOAuthClient() {
//   return new google.auth.OAuth2(
//     process.env.GOOGLE_CLIENT_ID!,
//     process.env.GOOGLE_CLIENT_SECRET!,
//     process.env.GOOGLE_REDIRECT_URI!
//   )
// }

// function header(headers: any[], name: string) {
//   return headers.find(h => (h.name || "").toLowerCase() === name.toLowerCase())?.value || ""
// }

// async function threadHasReply(oauth2: any, threadId: string, recipientEmail: string, sentAt: Date) {
//   const gmail = google.gmail({ version: "v1", auth: oauth2 })
//   const thr = await gmail.users.threads.get({
//     userId: "me",
//     id: threadId,
//     format: "metadata",
//     metadataHeaders: ["From","Date","Message-Id"]
//   })

//   const msgs = thr.data.messages || []
//   const sentAtMs = sentAt.getTime()
//   const recLow = recipientEmail.toLowerCase()

//   for (const m of msgs) {
//     const hs = m.payload?.headers || []
//     const from = (header(hs, "From") || "").toLowerCase()
//     const internalMs = m.internalDate ? Number(m.internalDate) : Date.parse(header(hs, "Date") || "")
//     // Considera reply se veio do destinatário e depois do envio
//     if (from.includes(recLow) && internalMs > sentAtMs) {
//       return { replied: true, replyAt: new Date(internalMs) }
//     }
//   }
//   return { replied: false, replyAt: null }
// }

// export async function runReplyPoller() {
//   console.log("[replyPoller] start")
//   const candidates = await EmailLog.find({
//     isFollowup: false,
//     replied: false,
//     status: "sent",
//     threadId: { $ne: null },
//   })
//     .sort({ createdAt: -1 })
//     .limit(200)
//     .lean()

//   for (const log of candidates) {
//     try {
//       const user = await User.findById(log.userId).lean()
//       if (!user?.google?.refreshToken) continue

//       const oauth2 = getOAuthClient()
//       oauth2.setCredentials({ refresh_token: user.google.refreshToken })

//       const { replied, replyAt } = await threadHasReply(
//         oauth2,
//         String(log.threadId),
//         String(log.to),
//         new Date(log.createdAt)
//       )

//       if (replied) {
//         await EmailLog.updateMany(
//           { threadId: log.threadId },
//           { $set: { replied: true, nextFollowupAt: null, replyAt: replyAt || new Date() } }
//         )
//         console.log(`[replyPoller] replied thread ${log.threadId}`)
//       }
//     } catch (err) {
//       console.error("[replyPoller] error:", err)
//     }
//   }
//   console.log("[replyPoller] done")
// }

// Stub sem leitura de Gmail — mantém export sem usar inbox / threads
//  export async function runReplyPoller() {
//    console.log("[replyPoller] skipped - Gmail read scope disabled")
//  }
