# Raqobatchilar auditi — quruvchilar (developer) uchun sotuv platformalari

Sana: 2026-12-16 · Tekshirilgan: uysot.uz, app.uysot.uz, uysotcrm.uz, salehouse.uz, Profitbase, MacroCRM (ochiq sahifalar va kataloglar)

> Eslatma: app.uysot.uz login talab qiladi, shuning uchun ichki funksiyalar ularning ochiq landing sahifasi (uysotcrm.uz) va demo-skrinshotlari asosida baholandi.

## 1. Uysot (uysot.uz + Uysot CRM)

**Ikki mahsulot:**
1. **uysot.uz — marketpleys** (xaridor uchun): yangi uylar katalogi, ipoteka kalkulyatori, xarita, ikkilamchi bozor, ijara, rieltorlar/agentliklar, quruvchilar reytingi, jurnal, "Reels" video. Kartochkada: xona soni, m², narx "dan", boʻlib toʻlash (masalan "134 mln + 8.7 mln/oy · 36 oy"), chegirma %.
2. **Uysot CRM (app.uysot.uz)** — quruvchi uchun SaaS. Daʼvo: 300+ quruvchi, 8+ yil. Modullar (menyu): *Dashboard, Buyurtmalar, CRM, Marketing, Toʻlovlar, Shourum, AI-assistent, Qoʻngʻiroqlar, AI-agent*.

| Modul | Nima qiladi |
|---|---|
| Marketing dashboard | Reklama xarajati, CPL, CPS (1 sotuv narxi), voronka (koʻrish → klik → lid → sifatli → ofisga tashrif → sotuv), kampaniyalar boʻyicha samaradorlik |
| CRM | Lidlar voronkasi (Kanban/jadval/roʻyxat), manba (Instagram, Telegram, Facebook, sayt), "unutilgan lid" qizil bilan, qoʻngʻiroq yozuvlari |
| Suhbat Score AI | Qoʻngʻiroqni AI baholaydi (100 ball), xatolar, menejerlar reytingi, "issiq mijoz" |
| Shaxmatka + 3D shourum | Blok/qavat boʻyicha kvartiralar statusi real vaqtda, 1 klikda bron, "bir kvartirani ikki marta sotib boʻlmaydi", 3D koʻrinish, kvartira ichida sayr |
| Toʻlovlar | Shartnoma, toʻlov jadvali (boshlangʻich + oylik), avtomatik SMS, qarzdorlar roʻyxati, kassa (naqd, terminal, bank, Payme, Uyim ilovasi) |
| Boss ilova + AI "Saida" | Rahbarga ertalabki hisobot, qarzdorlik tahlili, prognoz |
| Marketpleys integratsiyasi | Quruvchi obyektlari uysot.uz da avtomatik chiqadi (xaridorlar oqimi) |

**Kuchli tomonlari:** marketpleys + CRM bitta ekotizimda (lid oqimi), mahalliy toʻlov tizimlari, oʻzbek tilida AI, 24/7 qoʻllab-quvvatlash, joriy etishni oʻzlari qiladi.

**Zaif tomonlari / boʻshliqlar:**
- **Ombor (materiallar) va qurilish jarayoni yoʻq** — faqat sotuvga yoʻnaltirilgan. Quruvchining 2-katta ogʻrigʻi (material kirim/chiqim, obyektga sarf) qamrab olinmagan.
- 3D shourum — loyiha uchun alohida tayyorlanadi; quruvchi **oʻz chizmasini oʻzi 3D ga aylantira olmaydi**.
- Narx ochiq emas (demo orqali), kichik quruvchilar uchun kirish toʻsigʻi.
- Yopiq tizim: login orqali kirish, demo talab qilinadi.

## 2. SaleHouse (salehouse.uz)
CRM + AI + 3D. Shaxmatka **4 rejimda** (Shaxmatka, Shaxmatka+, Vizual, Jadval), filtrlar (xona, maydon, qavat, status, taʼmir), **muddati oʻtgan bron avtomatik bekor qilinadi**, tijoriy taklif PDF (logotip bilan), **butun uyni qavatlar diapazoni boʻyicha ommaviy yaratish**, shartnoma shabloni, kassa, qarzdorlik, IP-telefoniya, avto-taqsimlash, Windows/macOS/mobil ilovalar, 3D tur (bino → qavat → kvartira ichi), render ustida zonalarni belgilash muharriri, oʻzbek nutqini tanish.

## 3. Profitbase (Rossiya)
Vitrina va shaxmatka, onlayn bron, agent va xaridor kabinetlari; amoCRM / Bitrix24 bilan integratsiya. Saytga shaxmatka vidjeti.

## 4. MacroCRM (Rossiya)
Shaxmatka, bron, narx siyosati (dinamik narx), bitimlar. ~12 500 ₽/oy, 5 foydalanuvchigacha.

## 5. Dunyo bozori (global audit)

| Hudud | Mahsulot | Turi | Asosiy funksiyalar | Brickly uchun saboq |
|---|---|---|---|---|
| AQSh/Kanada | **Spark** (spark.re) | Yangi qurilish sotuv platformasi | CRM + inventar (kvartiralar) + email-marketing + loyiha analitikasi + raqamli shartnoma; agent boʻyicha sotuv tahlili | Raqamli imzo va broker/agent kabineti |
| Kanada | **Avesdo** | Sotuv + shartnoma | Onlayn shartnoma, depozit kuzatuvi, brokerlar portali | Xaridor oʻzi onlayn bron qiladigan portal |
| Hindiston | **Sell.Do** | Developer CRM | Real vaqtda inventar (kechki eksport emas), lid avto-taqsimlash, kanal-partnyorlar portali | Partnyor-rieltorlar uchun kabinet |
| Hindiston | **Farvision (Gamut)** | Real estate + qurilish ERP | Sotuv, taʼminot, ombor, material sarfi, buxgalteriya | Sotuv+ombor birlashuvi bozorda talab borligini tasdiqlaydi |
| Global (Salesforce) | **Propertybase** | Salesforce asosidagi CRM | Asosan broker/agentlar uchun, developer shaxmatkasi kuchsiz | Developerga ixtisoslashuv — afzallik |
| AQSh | **Procore** | Qurilish boshqaruvi | Materiallar: xariddan obyektga yetkazishgacha, PO qatorlari bilan qabul solishtirish, mobil inventar; narx ACV (yillik qurilish hajmi) boʻyicha | Ombor modulini PO (buyurtma) va yetkazib berish bilan kengaytirish |
| AQSh | **Buildertrend** | Turar-joy quruvchilar uchun | Smeta, byudjet, PO, hisob-faktura, toʻlovlar; ~$339–1099/oy (manbalar farq qiladi) | Smeta → PO → ombor zanjiri |
| Global | **Planner 5D (AI)** | Rejadan 3D | Reja rasmini yuklaydi, AI devorlarni tanib 3D loyihaga aylantiradi | Keyingi bosqich: devorlarni avtomatik aniqlash (CubiCasa5k kabi model) |
| MDH | **Bitrix24 "Shaxmatka zastroyshchika"** | CRM ilovasi | Shaxmatka CRM ichida, bron va rassrochka sotuv bilan sinxron | Mavjud CRM'lar bilan integratsiya (amoCRM/Bitrix24) |
| MDH | **EstateCRM, M2Lab** | Developer CRM | Interaktiv shaxmatka, bron, sayt uchun katalog vidjeti | Sayt vidjeti — bitta manbadan |

**Global xulosa:**
- Bozor ikkiga boʻlingan: **sotuv CRM'lari** (Uysot, SaleHouse, Spark, Sell.Do, Profitbase) va **qurilish/ERP** (Procore, Buildertrend, Farvision). Ularni birlashtirgan arzon SaaS kam — asosan Hindistondagi ogʻir ERP'lar (Farvision).
- 3D: xaridor tomonda koʻpchilik 3D turni **studiya tayyorlaydi** (SaleHouse, Uysot). Rejadan avtomatik 3D (Planner 5D) iste'molchi uchun, developer sotuviga ulanmagan → Brickly'ning “Chizma → 3D” moduli shu boʻshliqni toʻldiradi.
- Trendlar (2026): AI qoʻngʻiroq tahlili, real vaqt inventar, raqamli shartnoma/imzo, partnyor-agent portallari, rahbar uchun mobil ilova.

Manbalar: [spark.re](https://www.spark.re/product/), [G2 — Spark](https://www.g2.com/products/spark-crm/reviews), [Sell.Do blog](https://www.sell.do/blog/real-estate-crm-with-inventory-management-2026), [Farvision — SelectHub](https://www.selecthub.com/construction-management-software/farvision/), [Procore Materials](https://www.procore.com/materials), [TechRepublic — Buildertrend vs Procore](https://www.techrepublic.com/article/buildertrend-vs-procore/), [Planner 5D AI](https://planner5d.com/ai/floor-plan-to-3d-model), [Bitrix24 shaxmatka](https://www.bitrix24.ru/apps/app/it-quantum.chess/), [vc.ru obzor](https://vc.ru/services/2665278-obzor-crm-dlya-stroitelnykh-kompaniy), [uysotcrm.uz](https://uysotcrm.uz/ru/), [salehouse.uz](https://salehouse.uz/ru/)

> Perplexity: ulangan connector faqat mavjud Perplexity thread'larini oʻqiy oladi (yangi soʻrov yubora olmaydi). Perplexity'da tadqiqot qilib, thread ID ni bersangiz — natijalari shu yerga qoʻshiladi.

## Funksiyalar matritsasi

| Funksiya | Uysot | SaleHouse | Profitbase | MacroCRM | **Brickly (MVP)** |
|---|:-:|:-:|:-:|:-:|:-:|
| Shaxmatka (real vaqt statuslar) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Bron + avtomatik bekor qilish | ✅ | ✅ | ✅ | ✅ | ✅ |
| Shartnoma + boʻlib toʻlash jadvali | ✅ | ✅ | ➖ | ✅ | ✅ |
| Qarzdorlar / muddati oʻtgan toʻlovlar | ✅ | ✅ | ➖ | ✅ | ✅ |
| Lidlar voronkasi (Kanban) | ✅ | ✅ | via CRM | ✅ | ✅ |
| 3D bino (statuslar bilan) | ✅ | ✅ | ➖ | ➖ | ✅ |
| **Chizmadan 3D (quruvchi oʻzi)** | ❌ | qisman | ❌ | ❌ | ✅ |
| **Ombor (material kirim/chiqim, obyekt sarfi)** | ❌ | ❌ | ❌ | ❌ | ✅ |
| Tijoriy taklif (chop/PDF) | ? | ✅ | ✅ | ✅ | ✅ |
| AI qoʻngʻiroq tahlili | ✅ | ✅ | ➖ | ➖ | keyingi bosqich |
| Marketpleys / sayt vidjeti | ✅ | ➖ | ✅ | ➖ | keyingi bosqich |
| SMS / Payme / Click integratsiya | ✅ | ✅ | ➖ | ➖ | keyingi bosqich |

## Brickly uchun xulosa (pozitsiyalash)
1. **Farqlovchi:** sotuv + **ombor/qurilish** bitta tizimda — raqobatchilarda yoʻq. Rahbar bitta ekranda ham tushumni, ham material sarfini koʻradi.
2. **Chizma → 3D:** quruvchi reja rasmini yuklab, devorlarni chizib, darhol 3D koʻradi — 3D studiyaga pul toʻlamasdan.
3. **Shaffof narx va self-service** (roʻyxatdan oʻtib darhol ishlash) — Uysot/SaleHouse "demo soʻrang" modeliga qarshi.
4. Keyingi bosqich: SMS (Eskiz/Playmobile), Payme/Click, IP-telefoniya + AI qoʻngʻiroq bahosi, sayt uchun shaxmatka vidjeti, mobil "Boss" ilova, koʻp foydalanuvchi va rollar.
