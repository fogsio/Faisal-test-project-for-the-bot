// Shared fixtures for the local test server and the Playwright tests.
// Every image is generated in code (scripts/png.mjs); no real pictures are stored.
import { testImage } from './png.mjs';

export const IMAGE_SPECS = {
  'og-1200x630.png': [1200, 630, 0],
  'photo-800x600.png': [800, 600, 1],
  'large-1600x1000.png': [1600, 1000, 2],
  'medium-800x600.png': [800, 600, 3],
  'small-320x240.png': [320, 240, 4],
  'lazy-1000x700.png': [1000, 700, 5],
  'pic-large-1200x800.png': [1200, 800, 6],
  'pic-small-400x300.png': [400, 300, 7],
  'pic-fallback-600x450.png': [600, 450, 0],
  'svgimg-500x260.png': [500, 260, 8],
  'bg-1280x720.png': [1280, 720, 9],
  'band-900x500.png': [900, 500, 10],
  'card-640x480.png': [640, 480, 11],
  'icon-32x32.png': [32, 32, 12],
  'pixel-1x1.png': [1, 1, 13],
  'flaky-720x480.png': [720, 480, 14],
  'added-1100x700.png': [1100, 700, 15],
  'logo-120x40.png': [120, 40, 3],
};

export const MISSING_IMAGE = 'missing-700x500.png';

const cache = new Map();

/** PNG bytes for a generated image name. */
export function imageBytes(name) {
  if (!cache.has(name)) {
    const [width, height, variant] = IMAGE_SPECS[name];
    cache.set(name, testImage(width, height, variant));
  }
  return cache.get(name);
}

export const PAGE_FIXTURE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>صفحة اختبار حصاد</title>
  <link rel="icon" href="data:,">
  <meta property="og:image" content="/__hasad__/images/og-1200x630.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <style>
    body { font-family: "Noto Sans Arabic", "Segoe UI", Tahoma, sans-serif; margin: 0; padding: 18px; background: #f4efe2; color: #1b2a22; }
    h1 { font-size: 22px; margin: 0 0 12px; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-start; }
    .row img { max-width: 190px; height: auto; border-radius: 8px; display: block; }
    .band { height: 110px; margin: 14px 0; border-radius: 10px; background-image: url("/__hasad__/images/band-900x500.png"); background-size: cover; background-position: center; }
    .hero-bg { height: 130px; margin: 10px 0; border-radius: 10px; background: #222 url("/__hasad__/images/bg-1280x720.png") center/cover no-repeat; }
    .card-bg { height: 90px; width: 220px; border-radius: 10px; background-image: url("/__hasad__/images/card-640x480.png"); background-size: cover; }
    svg { border-radius: 10px; display: block; margin-top: 10px; }
  </style>
</head>
<body>
  <h1>صفحة اختبار — صور متنوعة</h1>
  <div class="row">
    <img src="/__hasad__/images/photo-800x600.png" alt="صورة كبيرة" width="800" height="600">
    <img src="/__hasad__/images/small-320x240.png"
         srcset="/__hasad__/images/small-320x240.png 320w, /__hasad__/images/large-1600x1000.png 1600w, /__hasad__/images/medium-800x600.png 800w"
         sizes="190px" alt="صورة متعددة الأحجام">
    <picture>
      <source type="image/png" srcset="/__hasad__/images/pic-small-400x300.png 400w, /__hasad__/images/pic-large-1200x800.png 1200w">
      <img src="/__hasad__/images/pic-fallback-600x450.png" alt="صورة picture" width="600" height="450">
    </picture>
    <img data-src="/__hasad__/images/lazy-1000x700.png" src="/__hasad__/images/pixel-1x1.png" alt="صورة كسولة" width="1000" height="700">
    <img src="/__hasad__/images/icon-32x32.png" alt="أيقونة صغيرة" width="32" height="32">
    <img src="/__hasad__/images/pixel-1x1.png" alt="" width="1" height="1">
    <img src="/__hasad__/images/missing-700x500.png" alt="صورة مفقودة" width="700" height="500">
    <img src="/__hasad__/images/flaky-720x480.png" alt="صورة متقلبة" width="720" height="480">
    <img src="/__hasad__/not-an-image?name=fake-700x500.png" alt="ليست صورة" width="700" height="500">
  </div>
  <div class="band" role="img" aria-label="شريط بخلفية"></div>
  <div class="hero-bg" role="img" aria-label="خلفية رئيسية"></div>
  <div class="card-bg" role="img" aria-label="بطاقة بخلفية"></div>
  <svg width="240" height="130" viewBox="0 0 240 130" role="img" aria-label="رسم متجهي">
    <image href="/__hasad__/images/svgimg-500x260.png" width="240" height="130"/>
  </svg>
</body>
</html>`;

export const LOGIN_FIXTURE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8">
  <title>تسجيل الدخول — موقع تجريبي</title>
  <link rel="icon" href="data:,">
  <style>
    body { font-family: "Noto Sans Arabic", Tahoma, sans-serif; background: #eef1f4; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    form { background: #fff; padding: 24px; border-radius: 12px; width: 300px; box-shadow: 0 8px 30px rgba(0,0,0,.08); }
    h1 { font-size: 20px; margin: 0 0 14px; text-align: center; }
    input { width: 100%; box-sizing: border-box; padding: 9px; margin-bottom: 10px; border: 1px solid #ccd; border-radius: 8px; }
    button { width: 100%; padding: 10px; border: 0; border-radius: 8px; background: #1f4c38; color: #fff; font-size: 15px; }
    img { display: block; margin: 0 auto 12px; }
  </style>
</head>
<body>
  <form action="#" method="post">
    <img src="/__hasad__/images/logo-120x40.png" alt="شعار الموقع" width="120" height="40">
    <h1>تسجيل الدخول</h1>
    <input type="email" name="email" placeholder="البريد الإلكتروني" autocomplete="username">
    <input type="password" name="password" placeholder="كلمة المرور" autocomplete="current-password">
    <button type="submit">تسجيل الدخول</button>
  </form>
</body>
</html>`;

export const NOT_AN_IMAGE_BODY = '<!doctype html><html><head><title>403 Forbidden</title></head><body><h1>403 Forbidden</h1><p>Hotlinking is not allowed.</p></body></html>';
