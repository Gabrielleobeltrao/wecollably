import type { CreatorProfileBannerId } from "../lib/creatorProfileThemes"

/** Decorative vector artwork so each profile banner has its own composition. */
export default function CreatorProfileBannerArtwork({
  theme,
  className = "absolute inset-0 h-full w-full",
}: {
  theme: CreatorProfileBannerId
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 1200 320"
      preserveAspectRatio="xMidYMid slice"
      className={`pointer-events-none ${className}`}
    >
      {theme === "signature" && (
        <g fill="none" stroke="white" strokeLinecap="round">
          <path d="M600 390C735 290 760 194 850 122s180-55 260-139" strokeOpacity=".2" strokeWidth="2" />
          <path d="M660 370c115-93 147-184 229-242s140-43 222-112" strokeOpacity=".13" strokeWidth="1.5" />
          <path d="M818 320c59-69 85-137 153-174s110-18 169-68" strokeOpacity=".16" strokeWidth="1.5" />
          <circle cx="986" cy="110" r="56" strokeOpacity=".14" strokeWidth="1.5" />
          <circle cx="986" cy="110" r="72" strokeOpacity=".09" strokeWidth="1" />
        </g>
      )}

      {theme === "sunset" && (
        <g>
          <circle cx="930" cy="119" r="43" fill="#ffe6b7" fillOpacity=".7" />
          <circle cx="930" cy="119" r="59" fill="none" stroke="#fff1d5" strokeOpacity=".24" strokeWidth="2" />
          <path d="M0 190c135-34 222-31 338-4 108 25 182 21 290-16 100-35 192-36 287-6 93 30 177 23 285-16v79H0Z" fill="#4d294f" fillOpacity=".26" />
          <path d="M0 212c134-20 231-12 335 10 103 23 205 18 310-14 123-38 198-31 286-5 91 27 165 24 269-1v38H0Z" fill="#371f43" fillOpacity=".3" />
          <path d="M866 173h128M883 187h96M898 201h66" stroke="#fff0d6" strokeOpacity=".42" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {theme === "ocean" && (
        <g fill="none" stroke="#d6ffff" strokeLinecap="round">
          <path d="M-30 153c124-48 213-48 339 0s220 48 339 0 218-48 339 0 223 48 340 0" strokeOpacity=".34" strokeWidth="3" />
          <path d="M-30 179c124-48 213-48 339 0s220 48 339 0 218-48 339 0 223 48 340 0" strokeOpacity=".23" strokeWidth="2" />
          <path d="M-30 205c124-48 213-48 339 0s220 48 339 0 218-48 339 0 223 48 340 0" strokeOpacity=".17" strokeWidth="1.5" />
          <path d="M822 85c42-27 84-27 126 0s84 27 126 0" strokeOpacity=".35" strokeWidth="2" />
          <path d="M858 108c30-19 60-19 90 0s60 19 90 0" strokeOpacity=".24" strokeWidth="1.5" />
          <circle cx="1020" cy="74" r="3" fill="#e8ffff" fillOpacity=".65" stroke="none" />
          <circle cx="1085" cy="144" r="2" fill="#e8ffff" fillOpacity=".6" stroke="none" />
        </g>
      )}

      {theme === "blush" && (
        <g transform="translate(960 158)" fill="#ffe9f3" fillOpacity=".18" stroke="#fff2f7" strokeOpacity=".45" strokeWidth="1.5">
          <ellipse cx="0" cy="-31" rx="20" ry="45" transform="rotate(0)" />
          <ellipse cx="0" cy="-31" rx="20" ry="45" transform="rotate(45)" />
          <ellipse cx="0" cy="-31" rx="20" ry="45" transform="rotate(90)" />
          <ellipse cx="0" cy="-31" rx="20" ry="45" transform="rotate(135)" />
          <circle r="19" fill="#fff6fa" fillOpacity=".42" />
          <circle r="64" fill="none" strokeOpacity=".2" />
          <circle r="82" fill="none" strokeOpacity=".12" />
        </g>
      )}

      {theme === "talent" && (
        <g fill="none" stroke="#fff0fb" strokeLinecap="round">
          <path d="m1117 78 5 14 15 5-15 5-5 15-5-15-15-5 15-5Z" fill="#fff4c9" fillOpacity=".72" stroke="none" />
          <circle cx="40" cy="142" r="2.2" fill="#fff" fillOpacity=".58" stroke="none" />
          <circle cx="112" cy="78" r="2" fill="#fff" fillOpacity=".7" stroke="none" />
          <circle cx="202" cy="192" r="1.6" fill="#fff" fillOpacity=".62" stroke="none" />
          <circle cx="266" cy="42" r="2.7" fill="#fff" fillOpacity=".66" stroke="none" />
          <circle cx="300" cy="250" r="2.5" fill="#fff" fillOpacity=".72" stroke="none" />
          <circle cx="414" cy="145" r="1.6" fill="#fff" fillOpacity=".55" stroke="none" />
          <circle cx="454" cy="282" r="2.1" fill="#fff" fillOpacity=".68" stroke="none" />
          <circle cx="512" cy="54" r="2" fill="#fff" fillOpacity=".6" stroke="none" />
          <circle cx="616" cy="92" r="2.8" fill="#fff" fillOpacity=".7" stroke="none" />
          <circle cx="682" cy="216" r="1.5" fill="#fff" fillOpacity=".56" stroke="none" />
          <circle cx="705" cy="275" r="2.5" fill="#fff" fillOpacity=".72" stroke="none" />
          <circle cx="802" cy="48" r="2.2" fill="#fff" fillOpacity=".62" stroke="none" />
          <circle cx="872" cy="180" r="2.8" fill="#fff" fillOpacity=".66" stroke="none" />
          <circle cx="930" cy="91" r="2" fill="#fff" fillOpacity=".68" stroke="none" />
          <circle cx="1022" cy="128" r="1.7" fill="#fff" fillOpacity=".58" stroke="none" />
          <circle cx="1080" cy="250" r="2.5" fill="#fff" fillOpacity=".64" stroke="none" />
          <circle cx="1162" cy="164" r="2.3" fill="#fff" fillOpacity=".62" stroke="none" />
        </g>
      )}

      {theme === "talent-aurora" && (
        <g>
          <g className="talent-aurora-ribbon talent-aurora-ribbon--one">
            <path d="M-70 304c134-28 213-174 340-211 100-29 124 79 219 120 113 49 178-91 285-111 134-25 181 115 301 146 77 20 133-7 218-59v156H-70Z" fill="#43e0c1" fillOpacity=".2" />
            <path d="M-50 283c135-43 221-161 334-187 95-22 132 75 221 107 117 42 174-79 283-96 119-19 180 99 294 129 72 19 127-3 190-40" fill="none" stroke="#c3fff2" strokeOpacity=".72" strokeWidth="3" />
            <path d="M-40 319c141-44 222-138 331-160 87-18 127 58 216 91 116 43 184-69 289-79 114-10 168 82 279 111 78 20 132 1 201-26" fill="none" stroke="#a6f8db" strokeOpacity=".58" strokeWidth="1.5" />
          </g>
          <g className="talent-aurora-ribbon talent-aurora-ribbon--two">
            <path d="M-40 249c127 29 216-110 323-150 95-35 140 34 221 75 94 48 155 2 240-44 121-66 211-24 307 60 76 66 134 103 250 41v109H-40Z" fill="#a67be8" fillOpacity=".15" />
            <path d="M-35 223c134 20 214-90 321-126 91-31 141 28 224 64 94 41 154 6 239-36 116-57 197-21 294 55 82 64 146 95 254 51" fill="none" stroke="#e9d6ff" strokeOpacity=".62" strokeWidth="2" />
            <path d="M-20 197c135 12 210-68 317-102 82-26 138 20 222 52 91 35 155 12 235-24 108-48 183-17 279 48 87 59 158 82 263 60" fill="none" stroke="#f3d9ff" strokeOpacity=".48" strokeWidth="1.5" />
          </g>
        </g>
      )}

      {theme === "pro-ember" && (
        <g>
          <path d="M680 320 875 0h128L805 320Z" fill="#ffd2ab" fillOpacity=".17" />
          <path d="M815 320 1008 0h88L903 320Z" fill="#fff1d9" fillOpacity=".2" />
          <path d="M985 320 1140 70l60-98v348Z" fill="#ffb37c" fillOpacity=".19" />
          <path d="m894 320 88-142 68 142Z" fill="none" stroke="#ffe8d2" strokeOpacity=".42" strokeWidth="2" />
          <path d="m1012 320 89-142 85 142Z" fill="none" stroke="#ffe8d2" strokeOpacity=".25" strokeWidth="1.5" />
          <path d="M740 300h430" stroke="#ffe8d2" strokeOpacity=".18" strokeWidth="1" />
        </g>
      )}

      {theme === "plus-prism" && (
        <g stroke="#f7edff" strokeOpacity=".55" strokeWidth="1.5" strokeLinejoin="round">
          <path d="m930 82 81 40-9 92-72 53-76-53-9-92Z" fill="#e7d8ff" fillOpacity=".12" />
          <path d="m930 82 0 185-76-53-9-92Z" fill="#fff" fillOpacity=".13" />
          <path d="m930 82 81 40-9 92-72 53Z" fill="#f3bbff" fillOpacity=".12" />
          <path d="m845 122 85 45 81-45M854 214l76-47 72 47" fill="none" />
          <path d="m1064 74 7 19 20 7-20 7-7 20-7-20-20-7 20-7Z" fill="#fff" fillOpacity=".66" stroke="none" />
          <path d="m780 150 5 13 14 5-14 5-5 14-5-14-14-5 14-5Z" fill="#fff" fillOpacity=".5" stroke="none" />
        </g>
      )}

      {theme === "max-gold" && (
        <g fill="none" stroke="#fff0bd" strokeLinecap="round">
          <ellipse cx="968" cy="156" rx="184" ry="65" transform="rotate(-18 968 156)" strokeOpacity=".45" strokeWidth="2" />
          <ellipse cx="968" cy="156" rx="145" ry="48" transform="rotate(21 968 156)" strokeOpacity=".27" strokeWidth="1.5" />
          <circle cx="968" cy="156" r="36" fill="#ffe6a0" fillOpacity=".18" strokeOpacity=".65" strokeWidth="1.5" />
          <circle cx="968" cy="156" r="54" strokeOpacity=".2" strokeWidth="1" />
          <path d="m1095 72 7 20 21 7-21 7-7 21-7-21-21-7 21-7Z" fill="#fff0bd" fillOpacity=".8" stroke="none" />
          <path d="m819 212 5 14 14 5-14 5-5 14-5-14-14-5 14-5Z" fill="#fff0bd" fillOpacity=".55" stroke="none" />
          <circle cx="1119" cy="240" r="3" fill="#fff0bd" fillOpacity=".8" stroke="none" />
          <circle cx="791" cy="90" r="2.5" fill="#fff0bd" fillOpacity=".7" stroke="none" />
        </g>
      )}
    </svg>
  )
}
