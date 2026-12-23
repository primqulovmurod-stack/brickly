# Brickly — koʻp qavatli uy quruvchilari uchun platforma (MVP)

Sotuv, shaxmatka, shartnoma va boʻlib toʻlash, ombor va 3D bino — bitta tizimda.

## Ishga tushirish (Windows, hech narsa oʻrnatish shart emas)
`start.bat` ni ikki marta bosing **yoki**:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File server.ps1 -Port 8090
```

Soʻng brauzerda: http://localhost:8090

> 3D uchun Three.js internetdan (cdn.jsdelivr.net) yuklanadi. Qolgan hamma narsa oflayn ishlaydi.

## Login va rollar
**Hozir DEMO rejim yoqilgan:** istalgan login va parol bilan kirasiz (boʻsh qoldirsangiz ham).
Login sifatida `menejer`, `kassir` yoki `omborchi` yozsangiz — shu rol bilan, boshqa har qanday login bilan — administrator boʻlib kirasiz.

Haqiqiy ishlatishga oʻtganda serverni `-Secure` bilan ishga tushiring — shunda parollar tekshiriladi:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File server.ps1 -Port 8090 -Secure
```

Secure rejimda birinchi ochilishda **administrator (rahbar)** hisobini yaratasiz. Keyin “Foydalanuvchilar” boʻlimida xodimlarni qoʻshasiz.

| Rol | Koʻradi va qiladi |
|---|---|
| Administrator | Hammasi: dashboard, obyektlar va narxlar, shartnomani bekor qilish, foydalanuvchilar, faoliyat jurnali |
| Sotuv menejeri | Shaxmatka, bron, shartnoma, toʻlov qabul qilish, CRM, 3D, rejalarni koʻrish |
| Kassir | Shartnomalar va toʻlov qabul qilish, shaxmatkani koʻrish |
| Omborchi | Ombor (kirim/chiqim), 3D va rejalarni koʻrish |

- Parollar serverda PBKDF2 bilan xeshlanadi (`data/users.json`), sessiya — HttpOnly cookie (12 soat).
- 5 marta notoʻgʻri paroldan keyin login 60 soniyaga bloklanadi.
- Ruxsatlar **serverda** tekshiriladi: har bir rol faqat oʻz boʻlimlarini oladi va yozadi (`data/sections/*.json`).
- Har bir kirish, saqlash va rad etilgan urinish `data/activity.log` ga yoziladi (admin “Foydalanuvchilar” sahifasida koʻradi).
- Toʻlov, shartnoma, ombor harakati va lidda “kim qildi” saqlanadi.
- Parolni unutgan admin: serverni toʻxtatib, `data/users.json` ni oʻchiring — keyingi ochilishda yangi admin yaratiladi.

## Modullar
| Modul | Imkoniyatlar |
|---|---|
| Dashboard | Bugungi/oylik tushum, sotuvlar, muddati oʻtgan qarz, kvartiralar holati, toʻlov usullari, lidlar voronkasi, kam qolgan materiallar |
| Obyektlar | TJM va bloklar; blok yaratilganda qavat×kvartira avtomatik generatsiya; ommaviy narx oʻzgartirish |
| Shaxmatka | Blok/qavat setkasi, statuslar (boʻsh/bron/sotilgan/sotuvda emas), filtrlar, jadval rejimi; bron (muddati oʻtsa avto-bekor), shartnoma, tijoriy taklif (chop etish) |
| 3D bino | Butun TJM 3D da, rang = status, qavat kesimi, faqat boʻshlarni ajratish, kvartirani bosib tanlash/bron |
| CRM | Lidlar Kanban (drag & drop), manbalar statistikasi, “unutilgan lid” ogohlantirishi, byudjetga mos kvartiralar |
| Shartnoma · Toʻlov | Toʻlov jadvali, qisman toʻlovlar, qarzdorlar, toʻlovlar tarixi, 30 kunlik kutilayotgan toʻlovlar, jadvalni chop etish |
| Ombor | Materiallar qoldigʻi, kirim (oʻrtacha narx), chiqim obyektga, minimal qoldiq ogohlantirishi, obyektlar boʻyicha sarf |

## Tuzilma
- `server.ps1` — PowerShell HttpListener server (statik fayllar + `/api/db` + `/api/upload`)
- `data/db.json` — barcha maʼlumotlar (avtomatik saqlanadi), `data/uploads/` — chizma rasmlari
- `public/` — `index.html`, `app.css`, `app.js` (barcha modullar), `three-views.js` (3D)

## Keyingi bosqich
Foydalanuvchilar va rollar, SMS (Eskiz), Payme/Click, IP-telefoniya + AI qoʻngʻiroq bahosi, sayt uchun shaxmatka vidjeti, PO/yetkazib beruvchi zanjiri, rejadan devorlarni AI bilan avtomatik aniqlash, haqiqiy maʼlumotlar bazasi (PostgreSQL) va Node/Go backend.
