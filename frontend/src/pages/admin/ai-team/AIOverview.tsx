import { Activity, ArrowDownRight, ArrowUpRight, Bot, CircleCheck, CircleX, Clock3, Coins, Sparkles } from "lucide-react"
import { Link } from "react-router-dom"
import { AIPanel, AIMetricCard, AIPageHeader, AIStatusBadge, formatCompact, formatLatency, formatTimeAgo, formatUsd } from "../../../components/admin/ai-team/AITeamUI"
import { AI_TEAM_AGENTS, AI_TEAM_DAILY_ACTIVITY, AI_TEAM_EXECUTIONS, AI_TEAM_OVERVIEW, getExecutionAgentName } from "../../../lib/aiTeamMockData"

function ActivityBars() {
  const maxValue = Math.max(...AI_TEAM_DAILY_ACTIVITY.map((day) => day.success + day.failed))
  const chartWidth = 700
  const chartHeight = 190
  const plotTop = 12
  const plotHeight = 132
  const barWidth = 24
  const gap = 24
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center gap-4 text-[10px] font-semibold text-[#77718f]">
      <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-[#7969b7]" /> Succeeded</span>
      <span className="inline-flex items-center gap-1.5"><i className="h-2 w-2 rounded-sm bg-[#e68a9d]" /> Failed</span>
      <span className="ml-auto text-[#aaa4b5]">Last 14 days</span>
    </div>
    <div className="mt-3 overflow-x-auto [scrollbar-width:thin]">
      <svg role="img" aria-label="Daily successful and failed agent calls for the last 14 days" viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="h-[170px] min-w-[620px] w-full">
        {[0, 0.33, 0.66, 1].map((step) => {
          const y = plotTop + plotHeight * step
          return <g key={step}><line x1="4" y1={y} x2={chartWidth - 4} y2={y} stroke="#eeeaf4" strokeDasharray={step === 1 ? undefined : "3 5"} /><text x="0" y={y - 3} fontSize="8" fill="#a7a0b3">{Math.round(maxValue * (1 - step))}</text></g>
        })}
        {AI_TEAM_DAILY_ACTIVITY.map((day, index) => {
          const x = 35 + index * (barWidth + gap)
          const successHeight = (day.success / maxValue) * plotHeight
          const failHeight = (day.failed / maxValue) * plotHeight
          return <g key={day.label}>
            <rect x={x} y={plotTop + plotHeight - successHeight} width={barWidth} height={successHeight} rx="5" fill="#7969b7" />
            <rect x={x} y={plotTop + plotHeight - successHeight - failHeight} width={barWidth} height={Math.max(failHeight, 2)} rx="4" fill="#e68a9d" />
            {index % 2 === 0 && <text x={x + barWidth / 2} y={plotTop + plotHeight + 18} textAnchor="middle" fontSize="8" fill="#9690a4">{day.label.replace("Nov ", "N ").replace("Dec ", "D ")}</text>}
          </g>
        })}
      </svg>
    </div>
  </div>
}

function CostLine() {
  const values = AI_TEAM_DAILY_ACTIVITY.map((day) => day.cost)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const width = 700
  const height = 180
  const top = 18
  const plotHeight = 116
  const plotWidth = 650
  const points = values.map((value, index) => {
    const x = 24 + index * (plotWidth / (values.length - 1))
    const y = top + plotHeight - ((value - min) / Math.max(max - min, 0.1)) * plotHeight
    return [x, y] as const
  })
  const polyline = points.map(([x, y]) => `${x},${y}`).join(" ")
  const area = `24,${top + plotHeight} ${polyline} ${points[points.length - 1][0]},${top + plotHeight}`
  return <div className="min-w-0">
    <div className="flex items-center justify-between gap-3">
      <div><p className="text-2xl font-extrabold tracking-tight text-[#2f2b54]">{formatUsd(AI_TEAM_OVERVIEW.estimatedCostUsd)}</p><p className="mt-0.5 text-[10px] text-[#89839a]">Estimated cost across the preview period</p></div>
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[9px] font-bold text-emerald-700"><ArrowUpRight size={11} /> Cost trend</span>
    </div>
    <div className="mt-3 overflow-x-auto [scrollbar-width:thin]">
      <svg role="img" aria-label="Estimated daily model costs over the last 14 days" viewBox={`0 0 ${width} ${height}`} className="h-[165px] min-w-[620px] w-full">
        {[0, 1, 2].map((line) => { const y = top + line * (plotHeight / 2); return <line key={line} x1="10" y1={y} x2={width - 20} y2={y} stroke="#eeeaf4" strokeDasharray="3 5" /> })}
        <polygon points={area} fill="url(#ai-cost-fill)" opacity=".9" />
        <defs><linearGradient id="ai-cost-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#bf2d99" stopOpacity=".22" /><stop offset="100%" stopColor="#bf2d99" stopOpacity="0" /></linearGradient></defs>
        <polyline points={polyline} fill="none" stroke="#bf2d99" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {points.map(([x, y], index) => <circle key={index} cx={x} cy={y} r="3.5" fill="white" stroke="#bf2d99" strokeWidth="2" />)}
        {AI_TEAM_DAILY_ACTIVITY.map((day, index) => index % 2 === 0 && <text key={day.label} x={points[index][0]} y={height - 6} textAnchor="middle" fontSize="8" fill="#9690a4">{day.label}</text>)}
      </svg>
    </div>
    <div className="mt-1 flex items-center gap-1 text-[9px] text-[#aaa4b5]"><ArrowDownRight size={12} /> Estimates are illustrative; no billing data is connected.</div>
  </div>
}

export default function AIOverview() {
  const recent = AI_TEAM_EXECUTIONS.slice(0, 5)
  return <>
    <AIPageHeader eyebrow="System monitoring" title="Overview" description="High-level activity and estimated usage for the preview agent organization." action={<Link to="/adm/ai-team/executions" className="inline-flex h-9 items-center justify-center rounded-full border border-[#ddd6eb] bg-white px-3 text-[10px] font-bold text-[#5e51a8] transition hover:bg-[#f8f5fc] sm:text-xs">Open execution logs <Activity size={13} className="ml-1.5" /></Link>} />

    <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 xl:grid-cols-4">
      <AIMetricCard label="Total agents" value={String(AI_TEAM_AGENTS.length)} detail="1 General Manager · 3 departments" icon={Bot} tone="violet" />
      <AIMetricCard label="Calls" value={formatNumber(AI_TEAM_OVERVIEW.totalCalls)} detail="Across all agents in the preview" icon={Activity} tone="pink" />
      <AIMetricCard label="Successful calls" value={formatNumber(AI_TEAM_OVERVIEW.successfulCalls)} detail={`${AI_TEAM_OVERVIEW.successRate}% overall success rate`} icon={CircleCheck} tone="teal" />
      <AIMetricCard label="Failures" value={formatNumber(AI_TEAM_OVERVIEW.failedCalls)} detail="Includes retries and final errors" icon={CircleX} tone="orange" />
      <AIMetricCard label="Tokens" value={formatCompact(AI_TEAM_OVERVIEW.totalTokens)} detail="Input + output tokens" icon={Sparkles} tone="violet" />
      <AIMetricCard label="Estimated costs" value={formatUsd(AI_TEAM_OVERVIEW.estimatedCostUsd)} detail="Illustrative OpenAI usage estimate" icon={Coins} tone="pink" />
      <AIMetricCard label="Average execution" value={formatLatency(AI_TEAM_OVERVIEW.averageDurationMs)} detail="Average end-to-end duration" icon={Clock3} tone="teal" />
    </div>

    <div className="mt-4 grid min-w-0 gap-3 xl:grid-cols-[1.15fr_.85fr]">
      <AIPanel title="Call performance" description="Succeeded and failed calls by day; grouped bars use the same preview sample." action={<span className="rounded-full bg-[#f7f4fc] px-2 py-1 text-[9px] font-bold text-[#77718f]">Daily activity</span>}>
        <ActivityBars />
      </AIPanel>
      <AIPanel title="Usage trend" description="Estimated cost movement, shown separately from confirmed provider billing.">
        <CostLine />
      </AIPanel>
    </div>

    <div className="mt-4 grid min-w-0 gap-3 xl:grid-cols-[1fr_.75fr]">
      <AIPanel title="Recent activity" description="Latest sample execution traces across the organization." action={<Link to="/adm/ai-team/executions" className="text-[10px] font-bold text-[#5e51a8] hover:underline">View all</Link>}>
        <div className="divide-y divide-[#f0edf5]">
          {recent.map((execution) => {
            const agent = getExecutionAgentName(execution.agentId)
            return <Link key={execution.id} to={`/adm/ai-team/executions/${execution.id}`} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 hover:bg-[#fcfbfe]">
              <div className="flex min-w-0 items-center gap-3">
                <span className={`h-2 w-2 shrink-0 rounded-full ${execution.status === "Succeeded" ? "bg-emerald-500" : execution.status === "Failed" ? "bg-rose-500" : "bg-amber-400"}`} />
                <div className="min-w-0"><p className="truncate text-xs font-bold text-[#3d3657]">{agent}</p><p className="mt-0.5 truncate text-[10px] text-[#89839a]">{execution.origin} · {execution.userName}</p></div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5"><AIStatusBadge status={execution.status} /><span className="text-[9px] text-[#aaa4b5]">{formatTimeAgo(execution.startedAt)}</span></div>
            </Link>
          })}
        </div>
      </AIPanel>
      <AIPanel title="Organization health" description="Current mock status of the code-defined agent roster." action={<Link to="/adm/ai-team/organization" className="text-[10px] font-bold text-[#5e51a8] hover:underline">Open org chart</Link>}>
        <div className="grid grid-cols-3 gap-2">
          {[{ label: "Active", count: AI_TEAM_AGENTS.filter((agent) => agent.status === "Active").length, color: "text-emerald-700 bg-emerald-50" }, { label: "Idle", count: AI_TEAM_AGENTS.filter((agent) => agent.status === "Idle").length, color: "text-amber-700 bg-amber-50" }, { label: "Degraded", count: AI_TEAM_AGENTS.filter((agent) => agent.status === "Degraded").length, color: "text-rose-700 bg-rose-50" }].map((row) => <div key={row.label} className={`rounded-xl px-3 py-3 ${row.color}`}><p className="text-[9px] font-bold uppercase tracking-wide opacity-75">{row.label}</p><p className="mt-1 text-xl font-extrabold">{row.count}</p></div>)}
        </div>
        <p className="mt-4 text-[10px] leading-relaxed text-[#89839a]">The organization, models, permissions, prompts, and dependencies shown here are mock configuration data maintained in frontend code.</p>
      </AIPanel>
    </div>
  </>
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-US").format(value)
}
