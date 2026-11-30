/* ===== SUPABASE SETTINGS =====
   Where to find these two values:
   - Supabase dashboard > open your project > click the green "Connect" button at the top.
     The window shows your Project URL and your PUBLISHABLE key.
   - Or: Project Settings (gear icon, bottom of the left menu) > API Keys.

   SUPABASE_ANON_KEY below can hold the new "publishable" key (starts with sb_publishable_).
   An older project may still show an "anon" key; that also works for now.

   NEVER put the "secret" key (sb_secret_...) or the "service_role" key in this file or
   anywhere in the website. The publishable key is meant to be public; the database
   rules (RLS) are what protect your data. */
window.SIS_CONFIG = {
  SUPABASE_URL: "https://ticahmplmzrrfjjmxdyz.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_XE1gS8xmF62za7JOtGkm9w_mj7wh2IN"
};
