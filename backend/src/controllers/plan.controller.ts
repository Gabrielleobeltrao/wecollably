import { Request, Response } from "express"
import { Brand } from "../models/brand.js"
import {
  AI_CREDITS_TOKENS_PER_UNIT,
  PLAN_CATALOG,
} from "../config/planCatalog.js"
import { FOLLOWUP_LIMITS } from "../lib/followupLimits.js"

const DIRECTORY_COUNT_CACHE_MS = 5 * 60_000
let directoryCountCache: {
  expiresAt: number
  value: { standard: number; premium: number; total: number }
} | null = null

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Public plan/pricing data and aggregate directory counts; never returns email values. */
export async function getPublicPlanCatalog(_req: Request, res: Response) {
  try {
    const mailDomain = String(process.env.MAIL_FROM_DOMAIN || "wecollably.com")
      .trim()
      .toLowerCase()
      .replace(/^@/, "")
    const platformEmailPattern = new RegExp(`@(?:${escapeRegExp(mailDomain)}|wecollably\\.com)$`, "i")

    let directoryContacts = directoryCountCache?.expiresAt && directoryCountCache.expiresAt > Date.now()
      ? directoryCountCache.value
      : null

    if (!directoryContacts) {
      const [counts] = await Brand.aggregate([
        { $unwind: "$emailList" },
        {
          $match: {
            "emailList.email": { $type: "string", $regex: /\S+@\S+\.\S+/ },
            $or: [
              { "emailList.bouncedAt": null },
              { "emailList.email": { $regex: platformEmailPattern } },
            ],
          },
        },
        {
          $group: {
            _id: { brandId: "$_id", email: { $toLower: "$emailList.email" } },
            premium: { $max: { $cond: [{ $eq: ["$emailList.pro", true] }, 1, 0] } },
          },
        },
        {
          $group: {
            _id: null,
            standard: { $sum: { $cond: [{ $eq: ["$premium", 0] }, 1, 0] } },
            premium: { $sum: { $cond: [{ $eq: ["$premium", 1] }, 1, 0] } },
          },
        },
        { $project: { _id: 0, standard: 1, premium: 1 } },
      ])

      const standardContacts = Number(counts?.standard || 0)
      const premiumContacts = Number(counts?.premium || 0)
      directoryContacts = {
        standard: standardContacts,
        premium: premiumContacts,
        total: standardContacts + premiumContacts,
      }
      directoryCountCache = { value: directoryContacts, expiresAt: Date.now() + DIRECTORY_COUNT_CACHE_MS }
    }

    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=600")
    return res.json({
      plans: PLAN_CATALOG,
      directoryContacts,
      aiTokensPerCredit: AI_CREDITS_TOKENS_PER_UNIT,
      maxFollowupStepsPerContact: FOLLOWUP_LIMITS.maxCount.max,
    })
  } catch (error) {
    console.error("[plans] Could not build public plan catalog", error)
    return res.status(500).json({ error: "plan_catalog_unavailable" })
  }
}
