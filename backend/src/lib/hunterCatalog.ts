export const HUNTER_CATALOG_CATEGORIES = [
  { id: "beauty", label: "Beauty & personal care", filters: { industry: { include: ["Cosmetics", "Personal Care Product Manufacturing", "Retail Health and Personal Care Products"] } } },
  { id: "fashion", label: "Fashion & apparel", filters: { industry: { include: ["Apparel and Fashion", "Retail Apparel and Fashion", "Apparel Manufacturing"] } } },
  { id: "food", label: "Food & beverage", filters: { industry: { include: ["Food & Beverages", "Food and Beverage Services", "Food and Beverage Manufacturing"] } } },
  { id: "wellness", label: "Wellness & fitness", filters: { industry: { include: ["Health, Wellness and Fitness", "Wellness and Fitness Services"] } } },
  { id: "home", label: "Home & lifestyle", filters: { industry: { include: ["Consumer Goods", "Retail Furniture and Home Furnishings", "Furniture and Home Furnishings Manufacturing"] } } },
  { id: "travel", label: "Travel & hospitality", filters: { industry: { include: ["Leisure, Travel & Tourism", "Hospitality", "Travel Arrangements"] } } },
] as const

export type HunterCatalogCategory = typeof HUNTER_CATALOG_CATEGORIES[number]["id"]
