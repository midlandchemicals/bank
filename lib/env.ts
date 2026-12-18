import "server-only";

function need(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

export const env = {
  get supabaseUrl() {
    return need("SUPABASE_URL").replace(/\/$/, "");
  },
  get supabaseAnonKey() {
    return need("SUPABASE_ANON_KEY");
  },
  get serviceRoleKey() {
    return need("SUPABASE_SERVICE_ROLE_KEY");
  },
  /** bank_app login, via the Supabase transaction pooler in production */
  get databaseUrl() {
    return need("DATABASE_URL");
  },
  get siteUrl() {
    return (process.env.SITE_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")).replace(/\/$/, "");
  },
  /** Demo switcher: password sign-in for the seeded sample accounts. Never enable with real staff data. */
  get demoMode() {
    return process.env.DEMO_MODE === "true" && !!process.env.DEMO_PASSWORD;
  },
  get demoPassword() {
    return need("DEMO_PASSWORD");
  },
  /** Show "Sign in with NHS.net" once the Azure provider is configured in Supabase */
  get azureEnabled() {
    return process.env.AZURE_AUTH_ENABLED === "true";
  },
};
