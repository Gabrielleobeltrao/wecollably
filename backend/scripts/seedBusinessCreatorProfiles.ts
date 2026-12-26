import "dotenv/config"
import mongoose from "mongoose"
import connectDB from "../src/bd.js"
import { User } from "../src/models/user.js"

// Fictional creator profiles for exercising the Business directory/profile UI.
// Addresses use the reserved .test domain and passwordHash is deliberately
// omitted, so these records cannot sign in or receive email.
const DEMOS = [
  {
    firstName: "Mia", lastName: "Bennett", username: "mia-bennett-demo", email: "mia.bennett@business-demo.test", plan: "plus",
    city: "Miami", country: "United States", niche: "Beauty & Personal Care",
    bio: "Miami-based beauty creator sharing practical skincare routines, honest product testing, and everyday makeup for a sun-conscious lifestyle.",
    contentStyle: "Skincare routines, product reviews, GRWM, short-form tutorials",
    languages: ["English", "Spanish"], bannerTheme: "plus-prism",
    instagram: { handle: "miabennett.beauty", followers: 84200, avgViews: 31800, engagementRate: 4.8, mediaCount: 286, avgLikes: 4050, avgComments: 214, topCountry: "US", ageRange: "25-34", genderSplit: "82% women", accountType: "CREATOR", bio: "Skincare, SPF and easy everyday beauty" },
    tiktok: { handle: "miabennettbeauty", followers: 126000, avgViews: 57400, engagementRate: 6.2, mediaCount: 194, avgLikes: 7100, avgComments: 308, topCountry: "US", ageRange: "18-34", genderSplit: "78% women", accountType: "CREATOR", bio: "Real-life beauty reviews from Miami" },
    showInstagram: true, showTikTok: true,
  },
  {
    firstName: "Jordan", lastName: "Ellis", username: "jordan-ellis-demo", email: "jordan.ellis@business-demo.test", plan: "max",
    city: "Austin", country: "United States", niche: "Home & Lifestyle",
    bio: "A home and lifestyle storyteller focused on attainable room refreshes, thoughtful routines, and products that make busy weeks feel simpler.",
    contentStyle: "Home refreshes, organization, weekly routines, long-form reviews",
    languages: ["English"], bannerTheme: "max-gold",
    instagram: { handle: "jordanellishome", followers: 214000, avgViews: 68900, engagementRate: 5.1, mediaCount: 412, avgLikes: 10900, avgComments: 482, topCountry: "US", ageRange: "25-44", genderSplit: "74% women", accountType: "CREATOR", bio: "Comfortable homes and useful everyday finds" },
    youtube: { handle: "JordanEllisLiving", followers: 96300, avgViews: 41200, engagementRate: 4.4, mediaCount: 138, avgLikes: 5200, avgComments: 317, topCountry: "US", ageRange: "25-44", genderSplit: "71% women", accountType: "CHANNEL", bio: "Home projects, honest reviews and weekly resets" },
    showInstagram: true, showYouTube: true,
  },
  {
    firstName: "Camila", lastName: "Almeida", username: "camila-almeida-demo", email: "camila.almeida@business-demo.test", plan: "pro",
    city: "Orlando", country: "United States", niche: "Food & Beverage",
    bio: "Home cook and bilingual creator making approachable recipes, local food guides, and weeknight meals inspired by Brazilian and Florida flavors.",
    contentStyle: "Quick recipes, grocery finds, restaurant visits, family cooking",
    languages: ["Portuguese", "English"], bannerTheme: "pro-ember",
    instagram: { handle: "cozinhadacamila", followers: 57800, avgViews: 22300, engagementRate: 5.7, mediaCount: 331, avgLikes: 3280, avgComments: 186, topCountry: "US", ageRange: "25-44", genderSplit: "69% women", accountType: "CREATOR", bio: "Receitas simples, comida de verdade" },
    tiktok: { handle: "camilacozinha", followers: 90300, avgViews: 46100, engagementRate: 7.3, mediaCount: 217, avgLikes: 6100, avgComments: 273, topCountry: "US", ageRange: "18-44", genderSplit: "66% women", accountType: "CREATOR", bio: "Brazilian-inspired recipes in English and Portuguese" },
    showInstagram: true, showTikTok: true,
  },
  {
    firstName: "Avery", lastName: "Kim", username: "avery-kim-demo", email: "avery.kim@business-demo.test", plan: "free",
    city: "Los Angeles", country: "United States", niche: "Fashion & Apparel",
    bio: "Los Angeles fashion creator mixing wearable styling ideas with sustainable shopping notes and a practical take on getting dressed every day.",
    contentStyle: "Outfit styling, capsule wardrobes, thrift finds, fashion guides",
    languages: ["English", "Korean"], bannerTheme: "signature",
    instagram: { handle: "averykim.style", followers: 31900, avgViews: 11600, engagementRate: 4.2, mediaCount: 245, avgLikes: 1320, avgComments: 92, topCountry: "US", ageRange: "18-34", genderSplit: "76% women", accountType: "CREATOR", bio: "Wearable style and thoughtful finds" },
    showInstagram: true,
  },
  {
    firstName: "Noah", lastName: "Brooks", username: "noah-brooks-demo", email: "noah.brooks@business-demo.test", plan: "plus",
    city: "Denver", country: "United States", niche: "Fitness & Wellness",
    bio: "Trainer and outdoor enthusiast helping beginners build sustainable movement habits with clear workouts, trail days, and realistic recovery advice.",
    contentStyle: "Strength basics, outdoor training, gear tests, recovery tips",
    languages: ["English"], bannerTheme: "plus-prism",
    tiktok: { handle: "noahmovesoutside", followers: 118000, avgViews: 53700, engagementRate: 5.9, mediaCount: 302, avgLikes: 6900, avgComments: 241, topCountry: "US", ageRange: "18-34", genderSplit: "58% men", accountType: "CREATOR", bio: "Simple training and more time outdoors" },
    youtube: { handle: "NoahBrooksTraining", followers: 42600, avgViews: 18700, engagementRate: 4.6, mediaCount: 96, avgLikes: 2100, avgComments: 154, topCountry: "US", ageRange: "18-44", genderSplit: "61% men", accountType: "CHANNEL", bio: "Beginner-friendly training and outdoor gear" },
    showTikTok: true, showYouTube: true,
  },
  {
    firstName: "Priya", lastName: "Shah", username: "priya-shah-demo", email: "priya.shah@business-demo.test", plan: "pro",
    city: "New York", country: "United States", niche: "Technology",
    bio: "Consumer tech reviewer translating specs into useful buying advice, with a focus on creator tools, mobile workflows, and products worth keeping.",
    contentStyle: "Hands-on reviews, comparisons, desk setups, creator workflows",
    languages: ["English", "Hindi"], bannerTheme: "pro-ember",
    instagram: { handle: "priyashah.tech", followers: 68400, avgViews: 27400, engagementRate: 4.5, mediaCount: 197, avgLikes: 3100, avgComments: 203, topCountry: "US", ageRange: "18-34", genderSplit: "54% men", accountType: "CREATOR", bio: "Tech that earns a place in your workflow" },
    youtube: { handle: "PriyaShahReviews", followers: 139000, avgViews: 63200, engagementRate: 5.2, mediaCount: 121, avgLikes: 6800, avgComments: 406, topCountry: "US", ageRange: "18-34", genderSplit: "57% men", accountType: "CHANNEL", bio: "Clear, practical reviews for everyday tech" },
    showInstagram: true, showYouTube: true,
  },
] as const

async function main() {
  await connectDB()
  if (mongoose.connection.name !== "wecollably_dev") {
    throw new Error(`Refusing to seed demo creators into database ${mongoose.connection.name}`)
  }

  let created = 0
  for (const demo of DEMOS) {
    const { showInstagram, showTikTok, showYouTube, instagram, tiktok, youtube, ...identity } = demo
    const socials: Record<string, unknown> = {}
    if (instagram) socials.instagram = { ...instagram, source: "manual", connected: false, verified: false, platformVerified: false }
    if (tiktok) socials.tiktok = { ...tiktok, source: "manual", connected: false, verified: false, platformVerified: false }
    if (youtube) socials.youtube = { ...youtube, source: "manual", connected: false, verified: false, platformVerified: false }

    const result = await User.updateOne(
      { email: demo.email },
      { $set: {
        ...identity,
        role: "Creator",
        status: "active",
        emailVerified: false,
        unsubscribeToken: `business-demo-${demo.username}`,
        totalEmailsSent: 0,
        creatorProfile: {
          niche: demo.niche,
          bio: demo.bio,
          contentStyle: demo.contentStyle,
          languages: [...demo.languages],
          featuredWork: [],
        },
        socialAccounts: socials,
        publicProfile: {
          slug: demo.username,
          published: true,
          bannerTheme: demo.bannerTheme,
          showLocation: true,
          socialVisibilityConfigured: true,
          showInstagram: showInstagram === true,
          showTikTok: showTikTok === true,
          showYouTube: showYouTube === true,
          socialOrder: ["instagram", "tiktok", "youtube"].filter((platform) => Boolean(socials[platform])),
        },
      } },
      { upsert: true, runValidators: true, setDefaultsOnInsert: true },
    )
    if (result.upsertedCount) created += 1
  }

  console.log(`Seeded ${DEMOS.length} fictional Business directory profiles (${created} new, ${DEMOS.length - created} refreshed). Addresses end in .test; no login or email delivery is configured.`)
}

main().catch((error) => { console.error(error); process.exitCode = 1 }).finally(async () => { await mongoose.disconnect() })
