// Public frontend config. Both values are SAFE to ship in a browser:
// the publishable key only grants what Row Level Security allows (each user sees only their own rows).
// NEVER put the service_role / secret key here - this repo is public.
window.APP_CONFIG = {
  SUPABASE_URL: 'https://ccsmjphgoxetkriyrzgn.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_j5xsykCOKeeH1TLFw-aovA_-YcjBpCx',
  // Keyless in-browser Java runner (public Judge0 CE, JDK 17)
  JUDGE0_URL: 'https://ce.judge0.com',
  // Enable the Google button only after the Google provider is configured in Supabase Auth.
  GOOGLE_LOGIN_ENABLED: false,
};
