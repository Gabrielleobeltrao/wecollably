import type { AiSelectOption } from "../components/AiSelect"

/**
 * Single source of truth for the AI generator option lists used by:
 * - InfluencerTemplate (full editor)
 * - BrandPopup (compact inline panel)
 * Keeps Tone / Length / Goal / Language / Format / Emoji selectors consistent.
 */

export const AI_TONE_OPTIONS: AiSelectOption[] = [
  { value: "",             label: "Auto",         hint: "Let the AI choose" },
  { value: "friendly",     label: "Friendly",     hint: "Warm and conversational" },
  { value: "professional", label: "Professional", hint: "Polished and respectful" },
  { value: "playful",      label: "Playful",      hint: "Light and witty" },
  { value: "formal",       label: "Formal",       hint: "Reserved, for legacy brands" },
  { value: "bold",         label: "Bold",         hint: "Confident and direct" },
  { value: "casual",       label: "Casual",       hint: "Like a friendly DM" },
  { value: "enthusiastic", label: "Enthusiastic", hint: "High-energy and excited" },
  { value: "storytelling", label: "Storytelling", hint: "Leads with a hook" },
]

export const AI_LENGTH_OPTIONS: AiSelectOption[] = [
  { value: "",       label: "Auto",   hint: "Let the AI choose" },
  { value: "tiny",   label: "Tiny",   hint: "1 paragraph (~30–60 words)" },
  { value: "short",  label: "Short",  hint: "60–100 words" },
  { value: "medium", label: "Medium", hint: "120–200 words" },
  { value: "long",   label: "Long",   hint: "220–300 words" },
]

export const AI_GOAL_OPTIONS: AiSelectOption[] = [
  { value: "",               label: "Auto",           hint: "Let the AI choose" },
  { value: "free_product",   label: "Free product",   hint: "PR seeding in exchange for content" },
  { value: "paid_collab",    label: "Paid collab",    hint: "Open the rates conversation" },
  { value: "intro_call",     label: "Intro call",     hint: "Quick chat to explore fit" },
  { value: "just_say_hi",    label: "Just say hi",    hint: "Stay top-of-mind, no hard ask" },
  { value: "event_invite",   label: "Event invite",   hint: "Invite brand to an event" },
  { value: "affiliate",      label: "Affiliate",      hint: "Apply to ambassador program" },
  { value: "ugc_pitch",      label: "UGC pitch",      hint: "Offer brand-owned content" },
  { value: "reintroduction", label: "Reintroduction", hint: "Re-engage after a long gap" },
]

export const AI_LANGUAGE_OPTIONS: AiSelectOption[] = [
  { value: "",   label: "Auto",      hint: "Match the prompt" },
  { value: "en", label: "English",   hint: "Whole email in English" },
  { value: "pt", label: "Português", hint: "Inteiro em português (BR)" },
  { value: "es", label: "Español",   hint: "Todo en español neutro" },
]

export const AI_FORMAT_OPTIONS: AiSelectOption[] = [
  { value: "",        label: "Auto",    hint: "Let the AI choose" },
  { value: "prose",   label: "Prose",   hint: "Paragraphs only" },
  { value: "bullets", label: "Bullets", hint: "Scannable bullet list" },
  { value: "mixed",   label: "Mixed",   hint: "Intro + one short list + close" },
]

export const AI_EMOJI_OPTIONS: AiSelectOption[] = [
  { value: "",      label: "Auto",  hint: "Let the AI choose" },
  { value: "none",  label: "None",  hint: "No emoji at all" },
  { value: "light", label: "Light", hint: "At most one, in the subject" },
  { value: "heavy", label: "Heavy", hint: "Where they add personality" },
]
