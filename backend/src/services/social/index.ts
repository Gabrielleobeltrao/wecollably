import { instagram } from "./instagram.js"
import { tiktok }    from "./tiktok.js"
import { youtube }   from "./youtube.js"
import type { SocialPlatform, SocialProvider } from "./types.js"

export const PROVIDERS: Record<SocialPlatform, SocialProvider> = {
  instagram,
  tiktok,
  youtube,
}

export function getProvider(platform: string): SocialProvider | null {
  if (platform === "instagram" || platform === "tiktok" || platform === "youtube") {
    return PROVIDERS[platform]
  }
  return null
}

export type { SocialPlatform, SocialProvider } from "./types.js"
