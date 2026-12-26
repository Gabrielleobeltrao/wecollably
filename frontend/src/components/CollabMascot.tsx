import { useRef } from "react"

type MascotShape = "circle" | "oval" | "vertical-oval" | "soft-square" | "squircle" | "tall-squircle" | "pill" | "narrow-pill" | "wide-pill" | "arch" | "rounded-triangle" | "rounded-hexagon" | "rounded-pentagon" | "rounded-diamond" | "rounded-trapezoid" | "rounded-rectangle" | "wide-rectangle" | "rounded-bottom" | "tilted-pill" | "horizontal-oval"
type MascotStyle = { shape: MascotShape; color: string }

const MASCOTS: Record<string, MascotStyle> = {
  "general-manager": { shape: "soft-square", color: "#5E51A8" },
  manager: { shape: "soft-square", color: "#5E51A8" },
  hub: { shape: "soft-square", color: "#5E51A8" },
  "inbox-classifier": { shape: "rounded-hexagon", color: "#BF2D99" },
  bia: { shape: "rounded-hexagon", color: "#BF2D99" },
  "pitch-writer": { shape: "rounded-triangle", color: "#E87428" },
  theo: { shape: "rounded-triangle", color: "#E87428" },
  "profile-bio-writer": { shape: "pill", color: "#F3BF3F" },
  maya: { shape: "pill", color: "#F3BF3F" },
  "affiliate-specialist": { shape: "oval", color: "#D64778" },
  luca: { shape: "oval", color: "#D64778" },
  "follow-up-writer": { shape: "wide-pill", color: "#9840A2" },
  elena: { shape: "wide-pill", color: "#9840A2" },
  "reply-draft-assistant": { shape: "soft-square", color: "#ED9A34" },
  caio: { shape: "soft-square", color: "#ED9A34" },
  "template-content-writer": { shape: "rounded-pentagon", color: "#C43B8C" },
  "email-signature-designer": { shape: "rounded-trapezoid", color: "#8D62C5" },
  luna: { shape: "rounded-pentagon", color: "#C43B8C" },
  "workflow:max-inbox-auto-index": { shape: "rounded-rectangle", color: "#8050A5" },
  "inbox indexer": { shape: "rounded-rectangle", color: "#8050A5" },
  "workflow:inbox-auto-categorize": { shape: "squircle", color: "#D43E72" },
  "inbox sorter": { shape: "squircle", color: "#D43E72" },
  "creator-account-manager": { shape: "arch", color: "#D35061" },
  sofia: { shape: "arch", color: "#D35061" },
  "creator-account-service": { shape: "vertical-oval", color: "#EF9A35" },
  ravi: { shape: "vertical-oval", color: "#EF9A35" },
  "creator-template-tools": { shape: "rounded-diamond", color: "#B94391" },
  tessa: { shape: "rounded-diamond", color: "#B94391" },
  "creator-affiliate-tools": { shape: "rounded-trapezoid", color: "#7455A5" },
  iris: { shape: "rounded-trapezoid", color: "#7455A5" },
  "creator-writing-manager": { shape: "wide-rectangle", color: "#CC4A69" },
  lia: { shape: "wide-rectangle", color: "#CC4A69" },
  "brand-intelligence-manager": { shape: "circle", color: "#7860AA" },
  clara: { shape: "circle", color: "#7860AA" },
  "brand-enrichment-specialist": { shape: "tall-squircle", color: "#C74B5F" },
  noah: { shape: "tall-squircle", color: "#C74B5F" },
  "inbox-operations-manager": { shape: "tilted-pill", color: "#E36B37" },
  davi: { shape: "tilted-pill", color: "#E36B37" },
  "follow-up-operations-manager": { shape: "rounded-diamond", color: "#923EA0" },
  renan: { shape: "rounded-diamond", color: "#923EA0" },
  "platform-knowledge-service": { shape: "horizontal-oval", color: "#B94391" },
  nico: { shape: "horizontal-oval", color: "#B94391" },
  "platform-marketing-writer": { shape: "narrow-pill", color: "#E87428" },
  milo: { shape: "narrow-pill", color: "#E87428" },
}

const FALLBACK_SHAPES: MascotShape[] = ["circle", "oval", "vertical-oval", "soft-square", "squircle", "tall-squircle", "pill", "narrow-pill", "wide-pill", "arch", "rounded-triangle", "rounded-hexagon", "rounded-pentagon", "rounded-diamond", "rounded-trapezoid", "rounded-rectangle", "wide-rectangle", "rounded-bottom", "tilted-pill", "horizontal-oval"]
const FALLBACK_COLORS = ["#F3BF3F", "#EF9A35", "#E87428", "#DC5C4D", "#D64778", "#BF2D99", "#9840A2", "#5E51A8"]

function hashKey(value: string) {
  let hash = 0
  for (const character of value) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return hash
}

function mascotStyle(collabKey?: string | null, name?: string | null): MascotStyle {
  const candidates = [collabKey, name].filter((value): value is string => Boolean(value)).map((value) => value.trim().toLowerCase())
  for (const candidate of candidates) {
    if (MASCOTS[candidate]) return MASCOTS[candidate]
    const unprefixed = candidate.replace(/^(?:specialist|workflow):/, "")
    if (MASCOTS[unprefixed]) return MASCOTS[unprefixed]
  }
  const hash = hashKey(candidates[0] || "wecollably-collab")
  return { shape: FALLBACK_SHAPES[hash % FALLBACK_SHAPES.length], color: FALLBACK_COLORS[(hash >>> 4) % FALLBACK_COLORS.length] }
}

function MascotBody({ shape, color }: { shape: MascotShape; color: string }) {
  switch (shape) {
    case "circle":
      return <circle cx="32" cy="33" r="24" fill={color} />
    case "oval":
      return <ellipse cx="32" cy="34" rx="25" ry="20" fill={color} />
    case "vertical-oval":
      return <ellipse cx="32" cy="33" rx="20" ry="27" fill={color} />
    case "soft-square":
      return <rect x="8" y="10" width="48" height="47" rx="17" fill={color} />
    case "pill":
      return <rect x="9" y="15" width="46" height="39" rx="19.5" fill={color} />
    case "narrow-pill":
      return <rect x="16" y="7" width="32" height="50" rx="16" fill={color} />
    case "squircle":
      return <rect x="7" y="7" width="50" height="50" rx="22" fill={color} />
    case "tall-squircle":
      return <rect x="10" y="6" width="44" height="52" rx="20" fill={color} />
    case "arch":
      return <path d="M8 49 V30 C8 15.5 18.5 6 32 6 C45.5 6 56 15.5 56 30 V49 Q56 56 49 56 H15 Q8 56 8 49 Z" fill={color} />
    case "rounded-triangle":
      return <path d="M24 13 C28 6 36 6 40 13 L55 43 C59 50 55 56 47 56 H17 C9 56 5 50 9 43 Z" fill={color} />
    case "rounded-hexagon":
      return <path d="M23 7 H41 C44 7 46 8 48 11 L57 26 C59 29 59 33 57 36 L48 51 C46 54 44 56 41 56 H23 C20 56 18 54 16 51 L7 36 C5 33 5 29 7 26 L16 11 C18 8 20 7 23 7 Z" fill={color} />
    case "rounded-pentagon":
      return <path d="M28 7 C30 5 34 5 36 7 L54 20 C57 22 58 25 57 29 L50 51 C49 54 46 56 43 56 H21 C18 56 15 54 14 51 L7 29 C6 25 7 22 10 20 Z" fill={color} />
    case "rounded-diamond":
      return <path d="M28 7 C30 5 34 5 36 7 L56 28 C59 31 59 34 56 37 L36 57 C34 59 30 59 28 57 L8 37 C5 34 5 31 8 28 Z" fill={color} />
    case "wide-pill":
      return <rect x="5" y="16" width="54" height="36" rx="18" fill={color} />
    case "rounded-rectangle":
      return <rect x="7" y="9" width="50" height="48" rx="13" fill={color} />
    case "rounded-trapezoid":
      return <path d="M25 8 H39 Q44 8 46 13 L55 45 Q58 55 48 56 H16 Q6 55 9 45 L18 13 Q20 8 25 8 Z" fill={color} />
    case "wide-rectangle":
      return <rect x="6" y="13" width="52" height="43" rx="12" fill={color} />
    case "rounded-bottom":
      return <path d="M8 8 H56 V42 C56 51 49 58 40 58 H24 C15 58 8 51 8 42 Z" fill={color} />
    case "tilted-pill":
      return <rect x="8" y="15" width="48" height="38" rx="19" transform="rotate(-9 32 34)" fill={color} />
    case "horizontal-oval":
      return <ellipse cx="32" cy="33" rx="28" ry="17" fill={color} />
  }
  return null
}

/** Simple, expressive flat avatars for the Collab and Manager interfaces. */
export default function CollabMascot({ collabKey, name, size = 40, className = "" }: { collabKey?: string | null; name?: string | null; size?: number; className?: string }) {
  const { shape, color } = mascotStyle(collabKey, name)
  const animationSeed = hashKey(collabKey || name || "wecollably-collab")
  const gazeDelay = -((animationSeed % 6800) / 1000)
  const blinkDelay = -(((animationSeed * 17) % 5700) / 1000)
  const breatheMotion = useRef({ duration: 3.1 + Math.random() * 0.9, delay: -Math.random() * 4.2 }).current
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={`shrink-0 ${className}`} aria-hidden="true" focusable="false">
      <g className="collab-mascot-breathe" style={{ animationDelay: `${breatheMotion.delay}s`, animationDuration: `${breatheMotion.duration}s` }}>
        <g style={{ filter: "drop-shadow(0 1.6px 1.6px rgba(43, 32, 64, .2))" }}>
          <MascotBody shape={shape} color={color} />
        </g>
        <ellipse cx="32" cy="16" rx="5.5" ry="2" transform="rotate(-20 32 16)" fill="#fff" opacity=".14" />
        <g className="collab-mascot-gaze" style={{ animationDelay: `${gazeDelay}s` }}>
          <g className="collab-mascot-blink" style={{ animationDelay: `${blinkDelay}s` }}>
            <rect x="22.4" y="24.5" width="5.3" height="14" rx="2.65" transform="rotate(4 25.05 31.5)" fill="#fff" />
            <rect x="36.3" y="24.5" width="5.3" height="14" rx="2.65" transform="rotate(-4 38.95 31.5)" fill="#fff" />
          </g>
        </g>
      </g>
    </svg>
  )
}
