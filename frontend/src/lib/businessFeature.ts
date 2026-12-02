// Local development keeps Business available for the demo workspace. Production
// access requires an explicit opt-in at build time.
export const BUSINESS_FEATURE_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_BUSINESS_ENABLED === "true"

// Workspace creation stays closed, including locally, until deliberately enabled.
export const BUSINESS_SIGNUP_ENABLED =
  BUSINESS_FEATURE_ENABLED && import.meta.env.VITE_BUSINESS_SIGNUP_ENABLED === "true"
