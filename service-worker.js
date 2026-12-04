// Service Worker برای دستیار حرفه‌ای مشاور املاک
// استراتژی: اول شبکه (با مهلت کوتاه برای بازکردن صفحه)، اگر نبود یا کند بود از کش.
// نیازی نیست با هر آپدیت index.html عدد کش را بالا ببرید؛ فقط وقتی خودِ این فایل تغییر می‌کند.
const CACHE_NAME = 'amlak-crm-cache-v8';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png'
];
const NAV_TIMEOUT_MS = 4000; // اینترنت ضعیف: بعد از این مدت نسخهٔ ذخیره‌شده نشان داده می‌شود

// درخواست‌های لایسنس و همگام‌سازی هرگز نباید کش شوند؛ وگرنه در حالت آفلاین
// پاسخ قدیمیِ «معتبر» برگردانده می‌شود و محدودیت آفلاین بی‌اثر می‌شود.
const NO_CACHE_HOSTS = ['script.google.com', 'script.googleusercontent.com'];

const OFFLINE_HTML = '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>آفلاین</title>'
  + '<style>body{font-family:Tahoma,sans-serif;background:#f5f7fa;color:#1d2b3a;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center}'
  + '.b{max-width:340px}h1{font-size:20px}p{line-height:2;color:#5b6b7c;font-size:14px}button{margin-top:12px;padding:10px 22px;border:0;border-radius:10px;background:#0f2a43;color:#fff;font-size:14px}</style></head>'
  + '<body><div class="b"><h1>📡 اینترنت قطع است</h1><p>این دستگاه هنوز نسخهٔ آفلاین برنامه را ذخیره نکرده است.<br>یک بار با اینترنت روشن برنامه را کامل باز کنید و چند ثانیه صبر کنید؛ از آن به بعد بدون اینترنت هم باز می‌شود.</p>'
  + '<button onclick="location.reload()">تلاش دوباره</button></div></body></html>';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // اگر یک فایل (مثلاً آیکون) روی هاست نبود، نصب ورکر کلاً شکست نخورد
      Promise.all(APP_SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})))
    )
  );
  // عمداً skipWaiting فراخوانی نمی‌شود؛ ورکر جدید در حالت «waiting» می‌ماند
  // تا کاربر با دکمه «بروزرسانی الان» در نوار اطلاع‌رسانی، خودش تأیید کند.
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

async function fromCache(req, isNav) {
  const cache = await caches.open(CACHE_NAME);
  let hit = await cache.match(req);
  if (!hit) hit = await cache.match(req, { ignoreSearch: true });
  if (!hit && isNav) hit = (await cache.match('./index.html')) || (await cache.match('./'));
  return hit || null;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (NO_CACHE_HOSTS.includes(url.hostname)) return; // مستقیم به شبکه

  const isNav = req.mode === 'navigate';

  event.respondWith((async () => {
    const network = fetch(req, { cache: 'no-cache' }).then((response) => {
      // فقط پاسخ سالم کش شود تا صفحهٔ خطا (۴۰۴/۵۰۰) نسخهٔ خوب را خراب نکند
      if (response && response.status === 200 && (response.type === 'basic' || response.type === 'cors')) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(req, copy.clone());
          if (isNav) cache.put('./index.html', copy.clone()); // آدرس‌های مختلف باز کردن برنامه یک نسخه را به‌روز نگه دارند
        }).catch(() => {});
      }
      return response;
    });
    try {
      if (isNav) {
        // اگر نسخهٔ ذخیره‌شده هست و شبکه کند است، زیاد منتظر نمان
        const cached = await fromCache(req, true);
        if (cached) {
          const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NAV_TIMEOUT_MS));
          const first = await Promise.race([network.catch(() => null), timeout]);
          return first || cached;
        }
      }
      return await network;
    } catch (e) {
      const cached = await fromCache(req, isNav);
      if (cached) return cached;
      if (isNav) return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      return Response.error();
    }
  })());
});
