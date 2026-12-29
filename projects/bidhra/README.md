# بذرة — Bidhra

لعبة حديقة عائمة هادئة تعمل دون اتصال، بالعربية أولًا (اتجاه من اليمين إلى اليسار).
A calm, Arabic-first idle garden game that runs offline. Plain Canvas 2D pixel art, no game engine, no React.

**Play:** <https://fogsio.github.io/Faisal-test-project-for-the-bot/projects/bidhra/>

## How to play

1. اضغط أرضًا فارغة في الجزيرة، ثم اختر بذرة من شريط «ازرع» (أو من تبويب «البذور»).
2. النبات ينمو في الوقت الحقيقي، ويستمر في النمو وأنت بعيد (حتى 6 ساعات في البداية، وتزيد مع المخزن وساعة الرمل وبوابة النجوم).
3. المس النبات لتسقيه ولمساعدته. إذا نضج يظهر زر «احصد» — أو «احصد الكل».
4. بِع المحصول من تبويب «السلة» لتحصل على العملات والخبرة.
5. اشترِ بذورًا جديدة، وترقيات (رشّاشات، دفيئة، نحل، فوانيس، مخزن، سوق، مساعدون…) من تبويب «الترقيات»، وأراضي جديدة من تبويب «الأرض».
6. تابع الإنجازات (22 إنجازًا) من تبويب «الإنجازات».

### What is inside

- **جزيرة عائمة** مرسومة بالكامل بالبكسل عبر الكود: عشب، بيت، بركة، خلية نحل، فانوس، حقل، طيور، جزر بعيدة.
- **14 نوع نبات**: نعناع، ريحان، قمح، جزر، ياسمين، طماطم، فطر، فراولة، صبّار، دوّار الشمس، بطيخ، قرع، نخلة تمر، زيتون — لكل نوع وقت نمو وثمن وبيع ومراحل نمو (4 مراحل) وذوق خاص (يحب الريح، الشمس، المطر، البرد، الليل…).
- **24 ترقية** في أربع فئات: ماء ونمو، أرض وحصاد، سوق ومساعدة، وبيئة الليل والطقس.
- **طقس متغيّر**: صحو، شمس (تسرّع النمو نهارًا)، مطر (يسقي الأرض)، عاصفة (تضرّ إن لم تُحصد مبكرًا)، ضباب — يتغير كل ساعتين من ساعات اللعبة.
- **فصول** (ربيع، صيف، خريف، شتاء) لكل فصل نباتات تزدهر فيه، ودورة ليل ونهار كاملة.
- **موسيقى وأصوات** مولّدة بـ Web Audio API، مع زر كتم.
- **حفظ تلقائي** في المتصفح، مع تصدير/استيراد النسخة كنص، وزر بدء من جديد، ومعالجة آمنة للملفات التالفة.
- **تطبيق ويب (PWA)**: بيان تطبيق + عامل خدمة يخزّن كل الملفات، فيمكن تثبيت اللعبة على الهاتف وفتحها دون إنترنت. يعمل على هاتف 390×844 وعلى الحاسوب.

### Tips

- التبويبات: البذور، الترقيات، الأرض، السلة، الإنجازات، الإعدادات.
- الثمن يتغيّر مع التضخم كلما بعت أكثر، وبعض الترقيات تخفّضه.
- الحصاد يعطي خبرة؛ كل مستوى يفتح نباتات وترقيات جديدة.
- نخلة التمر والزيتون يحتاجان أيامًا — ابدأ بالنعناع والقمح ثم توسّع.

## Development

Requirements: Node 20+.

```bash
cd projects/bidhra
npm install          # dev dependencies only (Vite, TypeScript, Vitest, Playwright)
npm run dev          # local dev server
npm test             # Vitest unit tests for the rules (no DOM)
npm run typecheck    # tsc --noEmit (src, tests, e2e)
npm run build        # typecheck + vite build + copy built files and sw.js to this folder
npm run preview      # static server for the built site at http://127.0.0.1:4179/projects/bidhra/
npx playwright install chromium
npm run test:e2e     # Playwright tests against the built site (phone + desktop projects)
```

`npm run build` writes `index.html`, `assets/`, `icons/`, `manifest.webmanifest` and `sw.js` next to this README; those built files are committed so GitHub Pages serves the game directly from this folder. The Vite base is relative (`./`). The build is split into small named chunks (content, rules, plants, art, audio, ui) in `vite.config.ts`, so each file stays small and readable in the repository.

`npm run test:e2e` starts its own static server (`scripts/serve.mjs`) unless `http://127.0.0.1:4179/projects/bidhra/` is already running.

### Source layout

| Path | What |
| --- | --- |
| `src/rules/` | Pure game rules, no DOM: `content.ts` (species, upgrades, plots), `engine.ts` (actions and simulation), `time.ts`, `weather.ts`, `progress.ts`, `modifiers.ts`, `achievements.ts`, `state.ts`, `save.ts`, `format.ts`, `types.ts` |
| `src/art/art.ts` | Pixel-art renderer (sky, island, plots, plant drawing, weather, critters) on a 180×200 canvas |
| `src/art/plants.ts` | Pixel sprite rows for every species and growth stage |
| `src/art/pixels.ts` | Tiny pixel-canvas helper |
| `src/audio.ts` | Web Audio music loop and sound effects |
| `src/ui/tabs.ts` | HTML templates for the six shop tabs and the settings/backup panels |
| `src/main.ts` | UI, input, tabs, modals, autosave, service worker registration |
| `tests/` | Vitest unit tests: growth timing, offline progress, economy, purchases, upgrades, weather, save/load, achievements |
| `e2e/` | Playwright tests: full game loop, offline progress, offline cap, corrupt save, export/import/reset, layout, PWA offline start |
| `scripts/` | `publish.mjs` (copy build + stamp service worker), `serve.mjs`, `make-icons.mjs` (draws the icons from the pixel art) |
| `public/` | `manifest.webmanifest`, `sw.js` template, icons |

### Time model

- 1 game hour = 40 seconds of real time. A season is 48 game hours (32 real minutes); a day is 24 game hours (16 real minutes).
- World epoch: 20 March 2026, 06:00 UTC (spring day 1). The game clock and the weather are absolute functions of the timestamp, so offline progress and even the weather stay consistent across reloads and devices.
- Offline progress is simulated in 20-second chunks from `lastSeenAt` when the game reopens, with a cap of 6 hours (12 / 18 / 24 with storage upgrades).
