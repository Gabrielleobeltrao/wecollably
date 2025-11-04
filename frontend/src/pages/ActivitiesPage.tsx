import { useCallback, useEffect, useRef, useState } from "react"
import { fetchRecentActivity, type ActivityItem } from "../lib/api"
import ActivityCard from "../components/ActivityCard"
import IconButton from "../components/IconButton";

function Column({ title, items }: { title: string; items: ActivityItem[] }) {
  return (
    <div className="space-y-3">
      <h4 className="text-sm font-semibold text-[#2f2b54]">{title}</h4>
      {items.length === 0 ? (
        <div className="text-xs text-gray-500">No items.</div>
      ) : (
        items.map((it) => <ActivityCard key={it.id} item={it} />)
      )}
    </div>
  )
}

export default function ActivitiesPage() {
  const [items, setItems] = useState<ActivityItem[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [nextBefore, setNextBefore] = useState<string | null>(null)

  // Evita duplicatas mesmo que a API repita itens entre páginas
  const seenIdsRef = useRef<Set<string>>(new Set())

  const load = useCallback(
    async (cursor?: string, reset = false) => {
      try {
        setErr(null)
        setLoading(true)

        const res = await fetchRecentActivity({
          limit: 30,
          type: undefined,   // sem filtro
          before: cursor,    // cursor explícito para paginação
        })

        if (reset) {
          // Zera tudo no refresh/primeira carga
          seenIdsRef.current = new Set()
        }

        // Filtra itens já vistos
        const fresh = res.items.filter((it) => {
          if (seenIdsRef.current.has(it.id)) return false
          seenIdsRef.current.add(it.id)
          return true
        })

        setItems((prev) => (reset ? fresh : prev.concat(fresh)))

        // Regras para encerrar paginação
        if (!res.nextBefore || res.nextBefore === cursor || fresh.length === 0) {
          setNextBefore(null)
        } else {
          setNextBefore(res.nextBefore)
        }
      } catch (e: any) {
        setErr(e?.message || "Failed to load activity")
      } finally {
        setLoading(false)
      }
    },
    []
  )

  // Primeira carga
  useEffect(() => {
    load(undefined, true)
  }, [load])

  // —— colunas
  const colSent      = items.filter((i) => i.type === "sent")
  {/* const colOpened    = items.filter((i) => i.type === "opened") */}
  const colFollowups = items.filter((i) => i.type === "followup")
  // 🔒 replies desativados (dependiam da leitura do Gmail)
  // const colReplied   = items.filter((i) => i.type === "replied")
  const colErrors    = items.filter((i) => i.type === "failed")

  return (
    <div className="mr-10 my-10">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold text-[#2f2b54]">Activities</h1>

        <IconButton
          icon={
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="20"
              height="20"
              viewBox="0 0 24 24"
            >
              <path
                fill="currentColor"
                d="M22 12c0 5.523-4.477 10-10 10S2 17.523 2 12S6.477 2 12 2v2a8 8 0 1 0 4.5 1.385V8h-2V2h6v2H18a9.99 9.99 0 0 1 4 8"
              />
            </svg>
          }
          text={loading ? "Refreshing..." : "Refresh"}
          onClick={() => load(undefined, true)}
          disabled={loading}
          className="ml-auto gap-2 font-semibold text-[#2f2b54] hover:text-[#6f6aa1] transition"
        />
      </div>

      {err && <div className="text-sm text-red-600 mb-3">{err}</div>}

      {/* 5 colunas (responsivo) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <Column title="Sent" items={colSent} />
        {/* <Column title="Opened" items={colOpened} /> */}
        <Column title="Follow-ups" items={colFollowups} />
        {/* 🔒 coluna de “Replied” desativada */}
        {/* <Column title="Replied" items={colReplied} /> */}
        <Column title="Errors" items={colErrors} />
      </div>

      <div className="flex justify-center mt-6">
        <button
          onClick={() => nextBefore && load(nextBefore, false)}
          disabled={loading || !nextBefore}
          className="rounded-xl w-1/4 py-2 text-sm text-white bg-gradient-to-br from-[#2f2b54] to-[#6f6aa1] disabled:opacity-50"
        >
          {nextBefore ? (loading ? "Loading..." : "Load more") : "No more"}
        </button>
      </div>
    </div>
  )
}