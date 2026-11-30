"use strict";
/* بوت ملاحظات تلجرام — grammY
   /add نص (أو ردّ على رسالة بـ /add) · /list بصفحات وأزرار حذف · /search كلمة · /export ملف نصي · /clear
   كل مستخدم ملاحظاته خاصة فيه، وتنحفظ في data.json */
const fs = require("fs"), path = require("path");
try { for (const l of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) { const m = l.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ""); } } catch {}
const { Bot, InlineKeyboard, InputFile } = require("grammy");

const TOKEN = process.env.BOT_TOKEN;
if (!TOKEN) { console.error("ضع BOT_TOKEN في ملف .env (انسخ .env.example إلى .env)"); process.exit(1); }
const MAX_NOTES = 500, MAX_LEN = 1000, PAGE = 5;

const DB = path.join(__dirname, "data.json");
let db = { users: {} };
try { db = JSON.parse(fs.readFileSync(DB, "utf8")); } catch {}
if (!db.users) db.users = {};
const save = () => { const t = DB + ".tmp"; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DB); };
const U = id => db.users[id] || (db.users[id] = { next: 1, notes: [] });
const esc = s => String(s == null ? "" : s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const fmt = t => new Date(t).toISOString().slice(0, 10);
const line = (n, c) => `<b>#${n.id}</b> · ${fmt(n.at)}\n${esc(clip(n.t, c))}`;
/* يقصّ نص كل ملاحظة تدريجياً لحد ما تصير الرسالة تحت حد تلجرام (4096) */
const fit = (head, items) => { let t = ""; for (const c of [300, 150, 80, 40, 10]) { t = head + items.map(n => line(n, c)).join("\n\n"); if (t.length <= 4000) break; } return t.slice(0, 4000); };

const bot = new Bot(TOKEN);
bot.use(async (ctx, next) => { if (ctx.chat && ctx.chat.type !== "private") return; return next(); }); /* البوت للمحادثة الخاصة فقط */

bot.command(["start", "help"], ctx => ctx.reply(
  "📝 <b>بوت الملاحظات</b>\n\n/add نص — أضف ملاحظة (أو ردّ على أي رسالة بـ /add)\n/list — ملاحظاتك\n/search كلمة — بحث (يدعم #وسم)\n/del رقم — حذف ملاحظة\n/export — تصدير كل ملاحظاتك كملف نصي\n/clear — حذف كل الملاحظات\n\nملاحظاتك خاصة فيك فقط.",
  { parse_mode: "HTML" }));

bot.command("add", async ctx => {
  const r = ctx.msg.reply_to_message, text = (ctx.match.trim() || (r && (r.text || r.caption)) || "").trim();
  if (!text) return ctx.reply("اكتب الملاحظة بعد الأمر، مثال:\n/add اشتري حليب #مشتريات");
  if (text.length > MAX_LEN) return ctx.reply(`❌ الملاحظة طويلة، الحد ${MAX_LEN} حرف.`);
  const u = U(ctx.chat.id);
  if (u.notes.length >= MAX_NOTES) return ctx.reply(`❌ وصلت الحد الأقصى (${MAX_NOTES} ملاحظة). احذف بعضها.`);
  const n = { id: u.next++, t: text, at: Date.now() }; u.notes.unshift(n); save();
  return ctx.reply(`✅ تم الحفظ (رقم ${n.id})`);
});

function page(uid, p, list) {
  const total = Math.max(1, Math.ceil(list.length / PAGE)); p = Math.min(Math.max(p, 0), total - 1);
  const items = list.slice(p * PAGE, p * PAGE + PAGE), kb = new InlineKeyboard();
  const text = fit(`📝 <b>ملاحظاتك</b> (${list.length}) — صفحة ${p + 1}/${total}\n\n`, items);
  for (const n of items) kb.text(`🗑 حذف #${n.id}`, `d:${n.id}:${p}`).row();
  if (p > 0) kb.text("◀️ السابق", `p:${p - 1}`);
  if (p < total - 1) kb.text("التالي ▶️", `p:${p + 1}`);
  return { text, kb };
}
bot.command("list", ctx => {
  const l = U(ctx.chat.id).notes; if (!l.length) return ctx.reply("ما عندك ملاحظات. أضف أول واحدة بـ /add");
  const { text, kb } = page(ctx.chat.id, 0, l); return ctx.reply(text, { parse_mode: "HTML", reply_markup: kb });
});
bot.callbackQuery(/^p:(\d+)$/, async ctx => {
  const l = U(ctx.chat.id).notes; await ctx.answerCallbackQuery();
  if (!l.length) return ctx.editMessageText("ما عندك ملاحظات.").catch(() => {});
  const { text, kb } = page(ctx.chat.id, +ctx.match[1], l); return ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb }).catch(() => {});
});
bot.callbackQuery(/^d:(\d+):(\d+)$/, async ctx => {
  const u = U(ctx.chat.id), id = +ctx.match[1], k = u.notes.findIndex(n => n.id === id);
  if (k >= 0) { u.notes.splice(k, 1); save(); }
  await ctx.answerCallbackQuery({ text: k >= 0 ? "تم الحذف 🗑" : "الملاحظة محذوفة من قبل" });
  if (!u.notes.length) return ctx.editMessageText("ما عندك ملاحظات.").catch(() => {});
  const { text, kb } = page(ctx.chat.id, +ctx.match[2], u.notes); return ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb }).catch(() => {});
});

bot.command("search", ctx => {
  const q = ctx.match.trim().toLowerCase(); if (!q) return ctx.reply("اكتب كلمة البحث، مثال: /search حليب  أو  /search #مشتريات");
  const r = U(ctx.chat.id).notes.filter(n => n.t.toLowerCase().includes(q)).slice(0, 15);
  if (!r.length) return ctx.reply("ما لقيت شي 🔍");
  return ctx.reply(fit(`🔍 <b>${r.length >= 15 ? "أول 15 نتيجة" : r.length + " نتيجة"}</b>\n\n`, r), { parse_mode: "HTML" });
});
bot.command("del", ctx => {
  const id = parseInt(ctx.match, 10), u = U(ctx.chat.id), k = u.notes.findIndex(n => n.id === id);
  if (!id) return ctx.reply("اكتب رقم الملاحظة: /del 5");
  if (k < 0) return ctx.reply("ما لقيت ملاحظة بهالرقم.");
  u.notes.splice(k, 1); save(); return ctx.reply("🗑 تم الحذف.");
});
bot.command("export", async ctx => {
  const l = U(ctx.chat.id).notes; if (!l.length) return ctx.reply("ما عندك ملاحظات للتصدير.");
  const txt = [...l].reverse().map(n => `#${n.id} — ${fmt(n.at)}\n${n.t}`).join("\n\n----------\n\n");
  return ctx.replyWithDocument(new InputFile(Buffer.from(txt, "utf8"), "notes.txt"));
});
bot.command("clear", ctx => ctx.reply("⚠️ تحذف كل ملاحظاتك نهائياً؟", { reply_markup: new InlineKeyboard().text("نعم، احذف الكل", "clear:y").text("إلغاء", "clear:n") }));
bot.callbackQuery(/^clear:(y|n)$/, async ctx => {
  await ctx.answerCallbackQuery();
  if (ctx.match[1] === "y") { delete db.users[ctx.chat.id]; save(); return ctx.editMessageText("🗑 تم حذف كل الملاحظات.").catch(() => {}); }
  return ctx.editMessageText("تم الإلغاء.").catch(() => {});
});

bot.catch(e => console.error("bot error:", e.message));
bot.start({ drop_pending_updates: true, onStart: i => console.log(`✅ @${i.username} شغّال`) });
