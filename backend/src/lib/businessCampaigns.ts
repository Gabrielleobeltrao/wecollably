/** Mongo filter for campaigns that are accepting new creator applications. */
export function openBusinessCampaignFilter(now = new Date()) {
  return {
    status: "open",
    $and: [
      { $or: [{ applicationDeadline: null }, { applicationDeadline: { $gt: now } }] },
      {
        $or: [
          { creatorSlots: null },
          { $expr: { $lt: [{ $ifNull: ["$acceptedCount", 0] }, "$creatorSlots"] } },
        ],
      },
    ],
  }
}

export function isBusinessCampaignOpen(campaign: any, now = Date.now()) {
  if (campaign?.status !== "open") return false
  if (campaign.applicationDeadline && new Date(campaign.applicationDeadline).getTime() <= now) return false
  if (campaign.creatorSlots != null && Number(campaign.acceptedCount || 0) >= Number(campaign.creatorSlots)) return false
  return true
}
