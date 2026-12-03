# 💎 Xarajat — Shaxsiy Moliya Telegram Bot va Mini App

Foydalanuvchi botga oddiy matn ko'rinishida (masalan, `"Tushlik 35000"`, `"Taksi 15000"`, `"+5000000 oylik"`) yozadi. Bot xarajatlarni va daromadlarni avtomatik toifalarga ajratib SQLite bazasida saqlaydi, oylik hisobot beradi hamda **Telegram Mini App** ko'rinishida grafik va analitika bilan ochiladi.

## Imkoniyatlar
- **Tezkor matn tahlili**: `"Tushlik 35000"`, `"35 000 so'm tushlik"`, `"15k taksi"`, `"1.5mln ijara"`, `"+5000000 oylik"`, bir nechta qatorli xabarlar.
- **Gibrid toifalash**:
  - Tezkor o'zbekcha/ruscha/inglizcha kalit so'zlar bazasi (`Ovqat`, `Transport`, `Kiyim`, `Uy-joy`, `Sog'liq`, `Aloqa`, `Ko'ngilochar`, `Ta'lim`, `Boshqa`).
  - Inline tugma orqali toifani tuzatsangiz, bot shu so'zni **eslab qoladi** va keyingi safar to'g'ri toifaga qo'yadi.
  - Ixtiyoriy AI fallback (`AI_API_KEY` kiritilsa, Gemini yoki OpenAI orqali notanish izohlarni toifalaydi).
- **Telegram Mini App**:
  - Oylik qoldiq, daromad va xarajatlar kartasi.
  - Toifalar bo'yicha doiraviy diagramma (Donut chart) va kunlik xarajatlar grafigi.
  - Oylik byudjet limiti va ogohlantirishlar.
  - Amallarni qidirish, filtrlash, tahrirlash, o'chirish va CSV (Excel) eksport.

## Ishga tushirish

1. Paketlarni o'rnating:
   ```bash
   npm install
   ```

2. `.env.example` faylidan `.env` yarating:
   ```bash
   copy .env.example .env
   ```
   `.env` ichiga `@BotFather` dan olingan `BOT_TOKEN` ni yozing.

3. Loyihani ishga tushiring:
   ```bash
   npm start
   ```

4. **Mini App ni Telegram ichida ochish (HTTPS)**:
   Telegram Mini App tugmalari faqat `https://` manzil qabul qiladi. Mahalliy test uchun `cloudflared` yoki `ngrok` ishlatishingiz mumkin:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   Hosil bo'lgan `https://...` manzilni `.env` dagi `WEBAPP_URL=` qatoriga yozib botni qayta ishga tushiring.

   Mahalliy brauzerda ko'rish uchun esa `http://localhost:3000` ga kirishingiz mumkin (demo rejimda ishlaydi).

## Testlar
```bash
npm test
```
