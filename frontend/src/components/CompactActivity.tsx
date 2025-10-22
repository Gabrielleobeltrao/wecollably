import { useEffect, useState } from "react"
import { fetchRecentActivity, type ActivityItem } from "../lib/api"
import ActivityCard from "./ActivityCard"

export default function CompactActivity() {
  const [items, setItems] = useState<ActivityItem[] | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    fetchRecentActivity({ limit: 4 })
      .then(res => setItems(res.items))
      .catch(e => setErr(e?.message || "Failed to load activity"))
  }, [])

  return (
    <div className="flex-1 h-full rounded-[20px] border bg-white p-4">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-base font-semibold text-[#2f2b54]">Recent activity</h3>
      </div>

      {err && <div className="text-sm text-red-600 mb-2">{err}</div>}

      {!items ? (
        <div className="space-y-2">
          <div className="h-4 bg-gray-100 rounded animate-pulse" />
          <div className="h-4 bg-gray-100 rounded animate-pulse" />
          <div className="h-4 bg-gray-100 rounded animate-pulse" />
        </div>
      ) : items.length === 0 ? (
        <div className="text-sm text-gray-500">No recent activity yet.</div>
      ) : (
        <div className="grid gap-2">
          {items.map((it) => <ActivityCard key={it.id} item={it} />)}
        </div>
      )}
    </div>
  )
}