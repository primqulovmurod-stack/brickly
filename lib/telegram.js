// Brickly — Telegram shaxsiy akkauntini ulash (Ilm Town src/app/api/telegram/auth + lib/server/telegram dan ko'chirilgan).
// Har bir xodim o'z Telegram akkauntini bir marta ulaydi: QR kod (Telegram → Sozlamalar → Qurilmalar → Link Desktop Device)
// yoki telefon → kod → (2FA parol). Har bir qadam alohida so'rov; oraliq sessiya shifrlangan holda Blob'da saqlanadi.
// Hech narsa doimiy ulanib turmaydi: har so'rov sessiyani ochadi, ishini qiladi va yopadi — Vercel funksiyalarida ishlaydi.
import crypto from 'node:crypto';

const API_ID = Number(process.env.TELEGRAM_API_ID);
const API_HASH = process.env.TELEGRAM_API_HASH || '';
export const tgConfigured = () => !!(API_ID && API_HASH);

let TG = null; // kutubxona faqat kerak bo'lganda yuklanadi (og'ir)
async function lib() {
  if (TG) return TG;
  const [tgMod, qrMod] = await Promise.all([import('telegram'), import('qrcode')]);
  const tg = tgMod.default || tgMod;
  TG = { Api: tg.Api, TelegramClient: tg.TelegramClient, StringSession: tg.sessions.StringSession, computeCheck: tg.password.computeCheck, QRCode: qrMod.default || qrMod };
  return TG;
}

// ---------- sessiyani shifrlash (AES-256-GCM, kalit sayt maxfiy kalitidan olinadi) ----------
const keyOf = secret => crypto.createHash('sha256').update('brickly-tg|' + secret).digest();
function seal(plain, secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), body].map(b => b.toString('base64')).join('.');
}
function open(sealed, secret) {
  const [iv, tag, body] = sealed.split('.').map(s => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', keyOf(secret), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString('utf8');
}

// ---------- Telegram client ----------
function tgClient(T, session = '') {
  const client = new T.TelegramClient(typeof session === 'string' ? new T.StringSession(session) : session, API_ID, API_HASH, {
    connectionRetries: 1, timeout: 10, deviceModel: 'Brickly CRM', systemVersion: 'Web', appVersion: '1.0',
  });
  client.setLogLevel('error');
  return client;
}
const within = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`Telegram javob bermadi (${what})`)), ms))]);
const connect = client => within(client.connect(), 15000, 'ulanish');
const close = client => within(client.destroy(), 3000, 'uzish').catch(() => {});
const errText = e => e?.errorMessage || e?.message || String(e);

function friendly(e) {
  const m = errText(e);
  if (/PHONE_NUMBER_INVALID/.test(m)) return 'Telefon raqam notoʻgʻri';
  if (/PHONE_NUMBER_BANNED/.test(m)) return 'Bu raqam Telegramʼda bloklangan';
  if (/PHONE_CODE_INVALID/.test(m)) return 'Kod notoʻgʻri';
  if (/PHONE_CODE_EXPIRED/.test(m)) return 'Kodning muddati oʻtdi — qaytadan yuboring';
  if (/PASSWORD_HASH_INVALID/.test(m)) return 'Parol notoʻgʻri';
  if (/FLOOD_WAIT|FloodWait/i.test(m)) return 'Juda koʻp urinish — birozdan keyin qayta urining';
  if (/SEND_CODE_UNAVAILABLE/.test(m)) return 'Telegram boshqa usulda kod yubora olmaydi — bekor qilib, qaytadan boshlang';
  if (/API_ID_INVALID/.test(m)) return 'TELEGRAM_API_ID yoki API_HASH notoʻgʻri';
  return m;
}
function viaOf(T, sent) {
  if (!(sent instanceof T.Api.auth.SentCode)) return 'done';
  const t = sent.type, A = T.Api.auth;
  if (t instanceof A.SentCodeTypeApp) return 'app';
  if ([A.SentCodeTypeSms, A.SentCodeTypeSmsWord, A.SentCodeTypeSmsPhrase, A.SentCodeTypeFirebaseSms].some(C => C && t instanceof C)) return 'sms';
  if ([A.SentCodeTypeCall, A.SentCodeTypeFlashCall, A.SentCodeTypeMissedCall].some(C => C && t instanceof C)) return 'call';
  if (A.SentCodeTypeEmailCode && t instanceof A.SentCodeTypeEmailCode) return 'email';
  if (A.SentCodeTypeSetUpEmailRequired && t instanceof A.SentCodeTypeSetUpEmailRequired) return 'email_setup';
  return t?.className || 'unknown';
}
const canResend = (T, sent) => sent instanceof T.Api.auth.SentCode && !!sent.nextType;
const qrOf = (T, token) => T.QRCode.toString(`tg://login?token=${Buffer.from(token).toString('base64url')}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
const exportToken = (T, client) => client.invoke(new T.Api.auth.ExportLoginToken({ apiId: API_ID, apiHash: API_HASH, exceptIds: [] }));

// ---------- xabarlar (Ilm Town lib/server/telegram.ts: textOf, isPerson, pullDifference, sendText) ----------
function textOf(T, m) {
  if (m.message) return m.message;
  const media = m.media, A = T.Api;
  if (media instanceof A.MessageMediaPhoto) return '📷 Rasm';
  if (media instanceof A.MessageMediaDocument) {
    const attrs = (media.document instanceof A.Document ? media.document.attributes : []) || [];
    if (attrs.some(a => a instanceof A.DocumentAttributeAudio && a.voice)) return '🎤 Ovozli xabar';
    if (attrs.some(a => a instanceof A.DocumentAttributeVideo && a.roundMessage)) return '⏺ Video xabar';
    if (attrs.some(a => a instanceof A.DocumentAttributeSticker)) return 'Stiker';
    if (attrs.some(a => a instanceof A.DocumentAttributeVideo)) return '🎬 Video';
    if (attrs.some(a => a instanceof A.DocumentAttributeAudio)) return '🎵 Audio';
    return '📎 Fayl';
  }
  if (media instanceof A.MessageMediaContact) return `👤 Kontakt: ${media.firstName} ${media.lastName} ${media.phoneNumber}`.trim();
  if (media instanceof A.MessageMediaGeo || media instanceof A.MessageMediaGeoLive || media instanceof A.MessageMediaVenue) return '📍 Joylashuv';
  return 'Xabar';
}
const displayName = u => [u.firstName, u.lastName].filter(Boolean).join(' ') || (u.username ? `@${u.username}` : u.phone ? `+${u.phone}` : 'Telegram');
const handleOf = u => (u.username ? `@${u.username}` : u.phone ? `+${u.phone}` : '');
// Faqat haqiqiy odam bilan shaxsiy chat (bot, "Saved Messages" va Telegram xizmat akkaunti emas)
const isPerson = (u, meId) => !!u && !u.bot && !u.self && String(u.id) !== meId && !u.support && String(u.id) !== '777000';
const DEAD = /AUTH_KEY_UNREGISTERED|SESSION_REVOKED|USER_DEACTIVATED|AUTH_KEY_DUPLICATED/;

/**
 * Akkauntni yangilaydi: birinchi marta — faqat holatni saqlaydi (eski tarix olinmaydi), keyin — yangi xabarlar.
 * apply(batches) — xabarlarni CRM'ga yozadi; saveAcc(acc) — akkauntni saqlaydi.
 */
export async function telegramSync({ acc, saveAcc, apply, secret }) {
  if (!tgConfigured() || acc?.status !== 'active' || !acc.session) return { skipped: true };
  const T = await lib();
  const client = tgClient(T, open(acc.session, secret));
  try {
    await connect(client);
    const fresh = async since => { const s = await client.invoke(new T.Api.updates.GetState()); return { pts: s.pts, qts: s.qts, date: s.date, since: since ?? s.date }; };
    if (!acc.state) { await saveAcc({ ...acc, state: await fresh(), syncedAt: Date.now(), error: null }); return { count: 0, fresh: true }; }
    let state = acc.state; const since = state.since || 0; const meId = acc.tg_user_id || '';
    const byPeer = new Map();
    const add = (m, users) => {
      if (!(m instanceof T.Api.Message) || !(m.peerId instanceof T.Api.PeerUser) || m.date < since) return;
      const peer = String(m.peerId.userId); const u = users.get(peer);
      if (!isPerson(u, meId)) return;
      const b = byPeer.get(peer) || { user: u, messages: [] };
      b.user = u; b.messages = [...b.messages.filter(x => x.id !== m.id), m]; byPeer.set(peer, b);
    };
    for (let round = 0; round < 10; round++) {
      const diff = await within(client.invoke(new T.Api.updates.GetDifference({ pts: state.pts, qts: state.qts, date: state.date })), 20000, 'yangilanish');
      if (diff instanceof T.Api.updates.DifferenceEmpty) { state = { ...state, date: diff.date }; break; }
      if (diff instanceof T.Api.updates.DifferenceTooLong) { state = await fresh(state.since); break; } // juda orqada: hozirga o'tamiz
      const users = new Map(diff.users.filter(u => u instanceof T.Api.User).map(u => [String(u.id), u]));
      for (const m of diff.newMessages) add(m, users);
      for (const up of diff.otherUpdates) if (up instanceof T.Api.UpdateNewMessage || up instanceof T.Api.UpdateEditMessage) add(up.message, users);
      const s = diff instanceof T.Api.updates.Difference ? diff.state : diff.intermediateState;
      state = { ...state, pts: s.pts, qts: s.qts, date: s.date };
      if (diff instanceof T.Api.updates.Difference) break;
    }
    const batches = [...byPeer.values()].map(({ user, messages }) => ({
      peer: String(user.id), name: displayName(user), handle: handleOf(user), accessHash: user.accessHash ? String(user.accessHash) : '',
      messages: messages.sort((a, b) => a.date - b.date).map(m => ({ id: m.id, from: m.out ? 'me' : 'them', text: textOf(T, m), at: new Date(m.date * 1000).toISOString() })),
    }));
    if (batches.length) await apply(batches);
    await saveAcc({ ...acc, state, syncedAt: Date.now(), error: null });
    return { count: batches.reduce((n, b) => n + b.messages.length, 0) };
  } catch (e) {
    const msg = errText(e);
    // sessiya Telegram'dan yopilgan (Qurilmalar → Tugatish) yoki akkaunt yo'q
    await saveAcc({ ...acc, error: msg, ...(DEAD.test(msg) ? { status: 'code', session: null, state: null } : {}) });
    throw new Error(friendly(e));
  } finally { await close(client); }
}

/** CRM'dan javob: suhbat kelgan akkauntdan matn yuboradi. */
export async function telegramSend({ acc, peer, accessHash, text, secret }) {
  if (acc?.status !== 'active' || !acc.session) throw new Error('Telegram akkaunt ulanmagan');
  const T = await lib();
  const bigInt = (await import('big-integer')).default;
  const client = tgClient(T, open(acc.session, secret));
  try {
    await connect(client);
    const sent = await within(client.sendMessage(new T.Api.InputPeerUser({ userId: bigInt(peer), accessHash: bigInt(accessHash || '0') }), { message: text }), 30000, 'yuborish');
    return { id: sent.id, at: new Date(sent.date * 1000).toISOString() };
  } catch (e) { throw new Error(friendly(e)); }
  finally { await close(client); }
}

/** Brauzerga ko'rsatish xavfsiz qism. */
export const publicAccount = a => a && { status: a.status, phone: a.phone, name: a.name, username: a.username, error: a.error || null };

/**
 * Bitta so'rovni bajaradi. store: { get(): Account|null, put(Account), del() } — joriy xodimning akkaunti.
 * secret — sessiyani shifrlash kaliti. Qaytaradi: { status, body }.
 */
export async function telegramAuth({ method, body = {}, store, secret }) {
  if (!tgConfigured()) return method === 'GET' ? { status: 200, body: { configured: false, account: null } } : { status: 503, body: { error: 'Server sozlanmagan (TELEGRAM_API_ID / API_HASH)' } };
  const acc = await store.get();
  if (method === 'GET') return { status: 200, body: { configured: true, account: publicAccount(acc) } };
  const T = await lib();
  const bad = (error, status = 400) => ({ status, body: { error } });
  const save = client => seal(client.session.save(), secret);
  const put = patch => store.put({ ...(acc || {}), ...patch });
  async function withAccount(a, fn, ms = 40000) {
    const client = tgClient(T, a.session ? open(a.session, secret) : '');
    await connect(client);
    try { return await within(fn(client), ms, 'soʻrov'); } finally { await close(client); }
  }
  async function finish(client, base) {
    const meU = await client.getMe();
    await store.put({ ...base, status: 'active', session: save(client), phone_code_hash: null, tg_user_id: String(meU.id), name: [meU.firstName, meU.lastName].filter(Boolean).join(' '), username: meU.username || null, error: null, connectedAt: Math.floor(Date.now() / 1000) });
  }

  try {
    if (body.step === 'phone') {
      const phone = String(body.phone || '').replace(/[^\d+]/g, '');
      if (phone.replace(/\D/g, '').length < 9) return bad('Telefon raqamni toʻliq kiriting');
      if (acc?.status === 'active') return bad('Akkaunt allaqachon ulangan');
      const client = tgClient(T); await connect(client);
      try {
        const sent = await client.invoke(new T.Api.auth.SendCode({ phoneNumber: phone, apiId: API_ID, apiHash: API_HASH, settings: new T.Api.CodeSettings({}) }));
        if (!(sent instanceof T.Api.auth.SentCode)) return bad('Telegram kod yubormadi — qayta urinib koʻring');
        await store.put({ status: 'code', phone, phone_code_hash: sent.phoneCodeHash, session: save(client), error: null });
        return { status: 200, body: { next: 'code', via: viaOf(T, sent), canResend: canResend(T, sent) } };
      } finally { await close(client); }
    }

    if (body.step === 'qr') {
      if (acc?.status === 'active') return bad('Akkaunt allaqachon ulangan');
      const client = tgClient(T); await connect(client);
      try {
        const t = await within(exportToken(T, client), 15000, 'QR');
        if (!(t instanceof T.Api.auth.LoginToken)) return bad('QR kod olinmadi — qayta urinib koʻring');
        await store.put({ status: 'qr', phone: null, phone_code_hash: null, session: save(client), error: null });
        return { status: 200, body: { next: 'qr', qr: await qrOf(T, t.token), expires: t.expires } };
      } finally { await close(client); }
    }

    // QR ekranda turganda har 3 soniyada so'raladi: skanerlangach Telegram shu sessiyani kiritadi
    if (body.step === 'qr_poll') {
      if (!acc || acc.status !== 'qr' || !acc.session) return bad('Avval QR kodni oching');
      const res = await withAccount(acc, async client => {
        try {
          const t = await exportToken(T, client);
          if (t instanceof T.Api.auth.LoginTokenMigrateTo) {
            // skanerlangan, lekin akkaunt boshqa data-markazda: kirishni o'sha yerda yangi ulanish orqali tugatamiz
            const dc = await client.getDC(t.dcId);
            const session = new T.StringSession('');
            session.setDC(t.dcId, dc.ipAddress, dc.port);
            const there = tgClient(T, session); await connect(there);
            try {
              const r = await within(there.invoke(new T.Api.auth.ImportLoginToken({ token: t.token })), 15000, 'QR');
              if (!(r instanceof T.Api.auth.LoginTokenSuccess)) return { next: 'qr' };
              await finish(there, acc); return { next: 'done' };
            } catch (e) {
              if (errText(e) !== 'SESSION_PASSWORD_NEEDED') throw e;
              await put({ status: 'password', session: save(there) }); return { next: 'password' };
            } finally { await close(there); }
          }
          if (t instanceof T.Api.auth.LoginTokenSuccess) { await finish(client, acc); return { next: 'done' }; }
          await put({ session: save(client) });
          return { next: 'qr', qr: t instanceof T.Api.auth.LoginToken ? await qrOf(T, t.token) : undefined };
        } catch (e) {
          if (errText(e) !== 'SESSION_PASSWORD_NEEDED') throw e;
          await put({ status: 'password', session: save(client) }); return { next: 'password' };
        }
      });
      return { status: 200, body: res };
    }

    if (body.step === 'resend') {
      if (!acc || acc.status !== 'code' || !acc.session) return bad('Avval telefon raqamni kiriting');
      const sent = await withAccount(acc, async client => {
        const r = await client.invoke(new T.Api.auth.ResendCode({ phoneNumber: acc.phone, phoneCodeHash: acc.phone_code_hash }));
        if (r instanceof T.Api.auth.SentCode) await put({ phone_code_hash: r.phoneCodeHash, session: save(client) });
        return r;
      });
      return { status: 200, body: { next: 'code', via: viaOf(T, sent), canResend: canResend(T, sent) } };
    }

    if (body.step === 'code') {
      if (!acc || acc.status !== 'code' || !acc.session) return bad('Avval telefon raqamni kiriting');
      const code = String(body.code || '').replace(/\D/g, '');
      if (!code) return bad('Kodni kiriting');
      const next = await withAccount(acc, async client => {
        try { await client.invoke(new T.Api.auth.SignIn({ phoneNumber: acc.phone, phoneCodeHash: acc.phone_code_hash, phoneCode: code })); }
        catch (e) { if (errText(e) !== 'SESSION_PASSWORD_NEEDED') throw e; await put({ status: 'password', session: save(client) }); return 'password'; }
        await finish(client, acc); return 'done';
      });
      return { status: 200, body: { next, account: publicAccount(await store.get()) } };
    }

    if (body.step === 'password') {
      if (!acc || acc.status !== 'password' || !acc.session) return bad('Avval kodni kiriting');
      if (!body.password) return bad('Parolni kiriting');
      await withAccount(acc, async client => {
        const srp = await client.invoke(new T.Api.account.GetPassword());
        await client.invoke(new T.Api.auth.CheckPassword({ password: await T.computeCheck(srp, String(body.password)) }));
        await finish(client, acc);
      });
      return { status: 200, body: { next: 'done', account: publicAccount(await store.get()) } };
    }

    if (body.step === 'cancel' || body.step === 'logout') {
      if (acc?.status === 'active' && acc.session) await withAccount(acc, client => client.invoke(new T.Api.auth.LogOut())).catch(() => {});
      await store.del();
      return { status: 200, body: { ok: true } };
    }
  } catch (e) {
    console.error('[telegram]', errText(e));
    return bad(friendly(e));
  }
  return bad('unknown step');
}
