# 24/7 Ishlatish (Vercel va boshqa hostinglar)

Kompyuteringiz o‘chganda ham bot va Mini App 24/7 ishlashi uchun loyihani **Vercel** ga joylashtirish mumkin.

---

## Vercel’ga chiqarish (Bepul va 24/7)

Vercel’da fayl tizimi doimiy bo‘lmagani uchun loyiha Vercel’da **Telegram Webhook** + **PostgreSQL** rejimida ishlaydi (kompyuterda esa odatdagidek SQLite bilan ishlayveradi).

### 1. GitHub’ga yuklang
Loyiha papkasini GitHub’da yangi repository’ga push qiling (`.env`, `node_modules` va `data/` avtomatik yuklanmaydi).

### 2. Vercel’da loyihani ulang
1. [vercel.com](https://vercel.com) ga kiring → **Add New → Project** → GitHub repository’ingizni tanlang.
2. **Deploy** tugmasini bosing (yoki avval quyidagi 3-qadamni qiling).

### 3. PostgreSQL baza ulang (Vercel ichidan 2 marta bosish bilan)
1. Vercel loyihangiz ichida **Storage** tabiga kiring → **Create Database** → **Neon (Serverless Postgres)** ni tanlang (bepul rejim yetarli).
2. Yaratilgach uni loyihangizga **Connect** qiling — Vercel avtomatik ravishda `DATABASE_URL` / `POSTGRES_URL` o‘zgaruvchilarini qo‘shadi.

### 4. Environment Variables (Sozlamalar) ni kiriting
Vercel loyihangizda **Settings → Environment Variables** bo‘limiga kiring va qo‘shing:
- `BOT_TOKEN` = `@BotFather` dan olgan bot tokeningiz
- `WEBHOOK_SECRET` = ixtiyoriy maxfiy so‘z (masalan: `xarajat_secret_2026`)
- `TZ` = `Asia/Tashkent`

*(Eslatma: `WEBAPP_URL` ni kiritish shart emas — Vercel domeningizdan avtomatik olinadi. Agar xohlasangiz `https://sizning-loyiha.vercel.app` deb yozib qo‘yishingiz ham mumkin.)*

So‘ng **Deployments → Redeploy** qiling.

### 5. Telegram Webhook’ni bir marta ulang
Deploy muvaffaqiyatli tugagach, brauzeringizda quyidagi manzilni oching:
```text
https://SIZNING-LOYIHA.vercel.app/api/setup?secret=xarajat_secret_2026
```
*(Agar `WEBHOOK_SECRET` bermagan bo‘lsangiz, shunchaki `https://SIZNING-LOYIHA.vercel.app/api/setup` ni oching.)*

Natijada `"ok": true` va `Telegram webhook va Mini App menyusi muvaffaqiyatli ulandi!` xabari chiqadi.
Shu bilan tamom — botingiz ham, Mini App ham **kompyuteringiz o‘chiq bo‘lsa ham 24/7 ishlaydi!**

---

## Boshqa variantlar (agar SQLite’ning o‘zini ishlatmoqchi bo‘lsangiz)
- **Railway (Docker + Volume)** yoki **Ubuntu VPS (PM2 + Caddy)** haqida avvalgi qo‘llanma [Dockerfile](Dockerfile) orqali ishlaydi.
