// Налаштування сайту. Ці значення публічні — їх можна комітити.
// НІКОЛИ не вставляй сюди service_role / secret ключ Supabase чи секрет Twitch.
window.HOF_CONFIG = {
  // Supabase → Project Settings → Data API → Project URL
  SUPABASE_URL: 'https://mudenveubddujetjvyyw.supabase.co',
  // Supabase → Project Settings → API Keys → Publishable key (або legacy "anon public")
  SUPABASE_KEY: 'sb_publishable_HBIdbMlx0D6GBPNkXrQZlQ_ZRHp-feP',
  // Адреса Cloudflare Worker після `npx wrangler deploy`, без / в кінці
  WORKER_URL: 'https://hall-of-fame-api.norland77.workers.dev',
  // Необов'язково: твій User ID (Supabase → Authentication → Users). Тоді сайт показує й дозволяє редагувати лише твої ігри.
  OWNER_ID: 'b8882745-ba05-4cf4-ab1c-a4f902895b39',
};
