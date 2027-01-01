import { buildSocialVars } from "./socialTemplateVars.js"

export type TalentTemplateVariable = { key: string; label: string; group: string; description: string; sensitive?: boolean; aliases?: string[] }

export const TALENT_TEMPLATE_VARIABLES: TalentTemplateVariable[] = [
  { key: "creatorName", label: "Creator full name", group: "Creator", description: "First and last name from the creator account." },
  { key: "creatorFirstName", label: "Creator first name", group: "Creator", description: "First name from the creator account." },
  { key: "creatorLastName", label: "Creator last name", group: "Creator", description: "Last name from the creator account." },
  { key: "creatorUsername", label: "Creator username", group: "Creator", description: "WeCollably username with @." },
  { key: "creatorInstagram", label: "Instagram handle", group: "Creator", description: "Creator's Instagram username with @." },
  { key: "creatorTikTok", label: "TikTok handle", group: "Creator", description: "Creator's TikTok username with @." },
  { key: "creatorYouTube", label: "YouTube channel", group: "Creator", description: "Creator's YouTube channel or handle." },
  { key: "niche", label: "Niche", group: "Creator profile", description: "Creator profile niche." },
  { key: "contentStyle", label: "Content style", group: "Creator profile", description: "Creator profile content style." },
  { key: "bio", label: "Bio", group: "Creator profile", description: "Creator profile bio." },
  { key: "languages", label: "Languages", group: "Creator profile", description: "Languages listed on the creator profile." },
  { key: "location", label: "Location", group: "Creator profile", description: "Creator's city and country." },
  { key: "instagramHandle", label: "Instagram handle", group: "Social metrics", description: "Connected Instagram username." },
  { key: "instagramFollowers", label: "Instagram followers", group: "Social metrics", description: "Formatted Instagram follower count." },
  { key: "instagramAvgViews", label: "Instagram average views", group: "Social metrics", description: "Formatted Instagram average views." },
  { key: "instagramEngagement", label: "Instagram engagement", group: "Social metrics", description: "Instagram engagement rate." },
  { key: "instagramTopCountry", label: "Instagram top country", group: "Social metrics", description: "Top audience country, if provided." },
  { key: "instagramAgeRange", label: "Instagram audience age", group: "Social metrics", description: "Audience age range, if provided." },
  { key: "instagramGenderSplit", label: "Instagram audience gender", group: "Social metrics", description: "Audience gender split, if provided." },
  { key: "instagramVerified", label: "Instagram verified badge", group: "Social metrics", description: "Verified badge when the account is connected and verified." },
  { key: "instagramBlueCheck", label: "Instagram blue check", group: "Social metrics", description: "Platform verification badge when available." },
  { key: "tiktokHandle", label: "TikTok handle", group: "Social metrics", description: "Connected TikTok username." },
  { key: "tiktokFollowers", label: "TikTok followers", group: "Social metrics", description: "Formatted TikTok follower count." },
  { key: "tiktokAvgViews", label: "TikTok average views", group: "Social metrics", description: "Formatted TikTok average views." },
  { key: "tiktokEngagement", label: "TikTok engagement", group: "Social metrics", description: "TikTok engagement rate." },
  { key: "tiktokTopCountry", label: "TikTok top country", group: "Social metrics", description: "Top audience country, if provided." },
  { key: "tiktokAgeRange", label: "TikTok audience age", group: "Social metrics", description: "Audience age range, if provided." },
  { key: "tiktokGenderSplit", label: "TikTok audience gender", group: "Social metrics", description: "Audience gender split, if provided." },
  { key: "tiktokVerified", label: "TikTok verified badge", group: "Social metrics", description: "Verified badge when the account is connected and verified." },
  { key: "tiktokBlueCheck", label: "TikTok blue check", group: "Social metrics", description: "Platform verification badge when available." },
  { key: "tiktokLikeRatio", label: "TikTok like ratio", group: "Social metrics", description: "TikTok like ratio." },
  { key: "tiktokAvgLikes", label: "TikTok average likes", group: "Social metrics", description: "Average likes per TikTok post." },
  { key: "youtubeChannel", label: "YouTube channel", group: "Social metrics", description: "Connected YouTube channel." },
  { key: "youtubeSubscribers", label: "YouTube subscribers", group: "Social metrics", description: "Formatted YouTube subscriber count." },
  { key: "youtubeFollowers", label: "YouTube subscribers", group: "Social metrics", description: "Formatted YouTube subscriber count (alias)." },
  { key: "youtubeAvgViews", label: "YouTube average views", group: "Social metrics", description: "Formatted YouTube average views." },
  { key: "youtubeEngagement", label: "YouTube engagement", group: "Social metrics", description: "YouTube engagement rate." },
  { key: "youtubeTopCountry", label: "YouTube top country", group: "Social metrics", description: "Top audience country, if provided." },
  { key: "youtubeAgeRange", label: "YouTube audience age", group: "Social metrics", description: "Audience age range, if provided." },
  { key: "youtubeGenderSplit", label: "YouTube audience gender", group: "Social metrics", description: "Audience gender split, if provided." },
  { key: "youtubeVerified", label: "YouTube verified badge", group: "Social metrics", description: "Verified badge when the account is connected and verified." },
  { key: "youtubeBlueCheck", label: "YouTube blue check", group: "Social metrics", description: "Platform verification badge when available." },
  { key: "youtubeViewsPerSub", label: "YouTube views per subscriber", group: "Social metrics", description: "Formatted views-to-subscriber ratio." },
  { key: "youtubeBio", label: "YouTube bio", group: "Social metrics", description: "Connected channel description." },
  { key: "youtubeCountry", label: "YouTube country", group: "Social metrics", description: "Country set on the connected channel." },
  { key: "youtubeTopics", label: "YouTube topics", group: "Social metrics", description: "Topics on the connected channel." },
  { key: "youtubeChannelAge", label: "YouTube channel age", group: "Social metrics", description: "Approximate age of the connected channel." },
  { key: "youtubeAvgLikes", label: "YouTube average likes", group: "Social metrics", description: "Average likes per YouTube video." },
  { key: "youtubeAvgComments", label: "YouTube average comments", group: "Social metrics", description: "Average comments per YouTube video." },
  { key: "youtubeDaysSinceLastUpload", label: "Days since last YouTube upload", group: "Social metrics", description: "Approximate time since the last upload." },
  { key: "youtubeWatchTime", label: "YouTube watch time", group: "Social metrics", description: "Formatted channel watch time." },
  { key: "youtubeAvgViewDuration", label: "YouTube average view duration", group: "Social metrics", description: "Formatted average view duration." },
  { key: "totalReach", label: "Total reach", group: "Social metrics", description: "Sum of connected Instagram, TikTok and YouTube followers." },
  { key: "address", label: "Primary address", group: "Sensitive creator details", description: "Creator's primary shipping address. Insert only when sharing it is authorized.", sensitive: true },
  { key: "addressBlock", label: "Primary address block", group: "Sensitive creator details", description: "Primary address formatted across lines. Insert only when sharing it is authorized.", sensitive: true },
  { key: "addressCountry", label: "Primary address country", group: "Sensitive creator details", description: "Country from the primary address. Insert only when sharing it is authorized.", sensitive: true },
  { key: "addressLabel", label: "Primary address label", group: "Sensitive creator details", description: "Label of the primary address. Insert only when sharing it is authorized.", sensitive: true },
  { key: "addresses", label: "All saved addresses", group: "Sensitive creator details", description: "All creator addresses formatted for an email. Insert only when sharing them is authorized.", sensitive: true },
  { key: "firstName", label: "Brand contact first name", group: "Brand contact", description: "Contact first name from the brand directory (brand outreach only).", aliases: ["first name", "contact first name", "nome do contato", "primeiro nome do contato"] },
  { key: "companyName", label: "Brand name", group: "Brand contact", description: "Brand name (brand outreach only).", aliases: ["brand", "company", "company name", "nome da marca", "marca", "nome da empresa", "nome da companhia"] },
]

function withAt(value: unknown) {
  const handle = String(value || "").trim().replace(/^@+/, "")
  return handle ? `@${handle}` : ""
}

export function buildTalentCreatorTemplateVars(user: any): Record<string, string> {
  const first = String(user?.firstName || "").trim()
  const last = String(user?.lastName || "").trim()
  const username = String(user?.username || "").trim().replace(/^@+/, "")
  const social = buildSocialVars(user || {})
  return {
    ...social,
    creatorName: [first, last].filter(Boolean).join(" "),
    creatorFirstName: first,
    creatorLastName: last,
    creatorUsername: username ? `@${username}` : "",
    creatorInstagram: withAt(social.instagramHandle),
    creatorTikTok: withAt(social.tiktokHandle),
    creatorYouTube: social.youtubeChannel || "",
  }
}
