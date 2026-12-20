// Free mode: a bot with menus and buttons, no AI. Recognises the member by
// phone (Arbox), understands common words, and offers choices to tap.
import { simplifyClass, simplifyMembership } from "./arbox.js";
import { isoDate } from "./agent.js";
import { GYM } from "./gym.js";

const TZ = "Asia/Jerusalem";
const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function dayName(iso) {
  return DAY_NAMES[new Date(`${iso}T12:00:00Z`).getUTCDay()];
}
function nowHHMM(now) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
}
function formatDate(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}`;
}
function firstName(member) {
  return member?.arbox?.firstName || member?.whatsappName || "";
}

/** Map free text (or a tapped option id) to an action. */
export function route(text) {
  const id = text.match(/id=([^\]\s]+)/)?.[1];
  if (id) return { action: id };
  const t = text.toLowerCase();
  if (/נציג|בן אדם|אדם|לדבר עם|תתקשר|טלפון|צוות|הקפא|לבטל מנוי|ביטול מנוי|תלונה/.test(t)) return { action: "human" };
  if (/ניסיון|ניסיוני/.test(t)) return { action: "trial" };
  if (/מחר/.test(t)) return { action: "day_tomorrow" };
  if (/היום|עכשיו|הערב|הבוקר/.test(t)) return { action: "day_today" };
  if (/שיעור|אימון|מערכת|שעות|לוח|להירשם|הרשמה|crossfit|קרוספיט/.test(t)) return { action: "days" };
  if (/מנוי שלי|המנוי|נגמר|תוקף|חוב|יתרה|כניסות נשארו/.test(t)) return { action: "my_membership" };
  if (/מחיר|עולה|כמה זה|עלות|מנוי|כרטיסי/.test(t)) return { action: "prices" };
  if (/להתחיל|מתחיל|חדש/.test(t)) return { action: "trial" };
  if (/איפה|כתובת|הגעה|חניה|חנייה|מקלחת|ווייז|waze|מיקום/.test(t)) return { action: "address" };
  return { action: "menu" };
}

function mainMenu(member, greeting) {
  const identified = Boolean(member?.arbox);
  const options = [
    { id: "day_today", title: "שיעורים היום" },
    { id: "day_tomorrow", title: "שיעורים מחר" },
    { id: "days", title: "שיעורים בימים אחרים" },
    identified ? { id: "my_membership", title: "המנוי שלי" } : { id: "trial", title: "אימון ניסיון" },
    { id: "prices", title: "מנויים ומחירים" },
    { id: "address", title: "כתובת והגעה" },
    { id: "human", title: "לדבר עם הצוות" },
  ];
  return { text: greeting, options, listButton: "מה תרצו?" };
}

function greetingFor(member) {
  const name = firstName(member);
  if (member?.arbox) return `היי ${name}! 👋 במה אפשר לעזור?`;
  return `היי${name ? " " + name : ""}! 👋 ברוכים הבאים ל-CrossFit Savoy. במה אפשר לעזור?`;
}

async function classesFor(arbox, date, now) {
  const all = (await arbox.getSchedule(date, date)).map(simplifyClass);
  const today = isoDate(now);
  const cutoff = date === today ? nowHHMM(now) : "00:00";
  const upcoming = all.filter((c) => c.start >= cutoff).sort((a, b) => a.start.localeCompare(b.start));
  const classes = upcoming.filter((c) => !/open gym/i.test(c.name));
  const open = upcoming.filter((c) => /open gym/i.test(c.name));
  return { classes, open };
}

async function showDay(date, ctx) {
  const { classes, open } = await classesFor(ctx.arbox, date, ctx.now);
  const label = date === isoDate(ctx.now) ? "היום" : date === addDays(isoDate(ctx.now), 1) ? "מחר" : `יום ${dayName(date)} ${formatDate(date)}`;
  if (!classes.length && !open.length) {
    return ctx.send({ text: `אין שיעורים ${label} 🙃`, options: [{ id: "days", title: "יום אחר" }, { id: "menu", title: "תפריט ראשי" }] });
  }
  const rows = classes.slice(0, 9).map((c) => ({
    id: `cls_${c.date}_${c.schedule_id}`,
    title: `${c.start} ${c.name}`,
    description: [c.coach ? `מאמן/ת: ${c.coach}` : null, `עד ${c.max_participants} משתתפים`].filter(Boolean).join(" · "),
  }));
  if (open.length) rows.push({ id: `cls_${open[0].date}_${open[0].schedule_id}`, title: `Open Gym`, description: `${open[0].start}–${open.at(-1).end}` });
  return ctx.send({ text: `השיעורים ${label} 💪\nבחרו שיעור ואשלח לינק הרשמה:`, options: rows, listButton: "בחירת שיעור" });
}

async function showClass(date, scheduleId, ctx) {
  const c = (await ctx.arbox.getSchedule(date, date)).map(simplifyClass).find((x) => String(x.schedule_id) === String(scheduleId));
  if (!c) return ctx.send({ text: "לא מצאתי את השיעור הזה, אולי הוא השתנה.", options: [{ id: "days", title: "מערכת שעות" }] });
  const h = Number(c.cancel_until_hours_before);
  const cancel = h ? `\nאפשר לבטל עד ${h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`} לפני.` : "";
  return ctx.send({
    text: `*${c.name}* · יום ${dayName(c.date)} ${formatDate(c.date)} · ${c.start}–${c.end}${c.coach ? `\nמאמן/ת: ${c.coach}` : ""}\n\nלהרשמה 👇\n${c.registration_link}${cancel}`,
    options: [{ id: `day_${c.date}`, title: "שיעור אחר" }, { id: "menu", title: "תפריט ראשי" }],
  });
}

function dayPicker(ctx) {
  const today = isoDate(ctx.now);
  const rows = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(today, i);
    return { id: `day_${d}`, title: i === 0 ? "היום" : i === 1 ? "מחר" : `יום ${dayName(d)}`, description: formatDate(d) };
  });
  return ctx.send({ text: "לאיזה יום? 📅", options: rows, listButton: "בחירת יום" });
}

async function myMembership(ctx) {
  if (!ctx.member?.arbox) {
    return ctx.send({ text: "לא מצאתי מנוי על המספר הזה. רוצים לשמוע על המנויים?", options: [{ id: "prices", title: "מנויים ומחירים" }, { id: "trial", title: "אימון ניסיון" }] });
  }
  const ms = (await ctx.arbox.getUserMemberships(ctx.member.arbox.userId)).map(simplifyMembership).filter((m) => m.active && !m.cancelled);
  if (!ms.length) {
    return ctx.send({ text: `${firstName(ctx.member)}, לא מצאתי מנוי פעיל כרגע.`, options: [{ id: "prices", title: "מנויים ומחירים" }, { id: "human", title: "לדבר עם הצוות" }] });
  }
  const lines = ms.map((m) => `• *${m.name}*: ${m.end ? `בתוקף עד ${formatDate(m.end)}/${m.end.slice(0, 4)}` : "ללא תאריך סיום"}${m.debt ? ` · יתרה לתשלום: ₪${m.debt}` : ""}`);
  return ctx.send({ text: `המנוי שלך, ${firstName(ctx.member)}:\n${lines.join("\n")}`, options: [{ id: "days", title: "מערכת שעות" }, { id: "menu", title: "תפריט ראשי" }] });
}

function priceMenu(ctx) {
  return ctx.send({
    text: "מה מעניין אתכם?",
    options: [{ id: "kind_plan", title: "מנוי חודשי" }, { id: "kind_session", title: "כרטיסייה" }, { id: "kind_service", title: "אימון בודד / אישי" }],
  });
}

const normalisePlanName = (n) => String(n).replace(/\(C\)/gi, "").replace(/\s+/g, " ").trim().toLowerCase();

function featuredRank(t) {
  const i = GYM.featuredPlans.findIndex((f) => t.membership_type_name?.toLowerCase().includes(f.toLowerCase()));
  return i === -1 ? 999 : i;
}

async function showKind(kind, ctx) {
  const types = await ctx.arbox.getMembershipTypes();
  const seen = new Set();
  const offered = types
    .filter((t) => (t.active === 1 || t.active === true) && t.type === kind && Number(t.price) > 0)
    .filter((t) => !GYM.hiddenPlans.some((h) => t.membership_type_name?.includes(h)))
    .filter((t) => {
      const k = normalisePlanName(t.membership_type_name);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => featuredRank(a) - featuredRank(b) || a.price - b.price)
    .slice(0, 10);
  if (!offered.length) return ctx.send({ text: "אין כרגע מה להציג כאן. הצוות ישמח לעזור.", options: [{ id: "human", title: "לדבר עם הצוות" }] });
  return ctx.send({
    text: "בחרו כדי לקבל לינק לרכישה:",
    options: offered.map((t) => ({ id: `buy_${t.membership_type_id}`, title: t.membership_type_name, description: `₪${t.price}${t.sessions ? ` · ${t.sessions} כניסות` : ""}` })),
    listButton: "רשימה",
  });
}

async function showPlan(id, ctx) {
  const t = (await ctx.arbox.getMembershipTypes()).find((x) => String(x.membership_type_id) === String(id));
  if (!t) return priceMenu(ctx);
  return ctx.send({
    text: `*${t.membership_type_name}* · ₪${t.price}${t.description ? `\n${t.description}` : ""}\n\nלרכישה 👇\n${t.link}`,
    options: [{ id: "prices", title: "מנויים אחרים" }, { id: "human", title: "שאלה לצוות" }],
  });
}

function address(ctx) {
  return ctx.send({
    text: `📍 *${GYM.address}*\n${GYM.waze}\n\n🚗 ${GYM.parking}\n🚿 ${GYM.shower}`,
    options: [{ id: "days", title: "מערכת שעות" }, { id: "menu", title: "תפריט ראשי" }],
  });
}

function trial(ctx) {
  return ctx.send({
    text: `איזה כיף שאתם רוצים להתחיל! 🙌\n${GYM.trial}\n\nמה להביא: ${GYM.bring}`,
    options: [{ id: "days", title: "מערכת שעות" }, { id: "human", title: "שיחזרו אליי" }, { id: "address", title: "איפה אתם?" }],
  });
}

/** Handle one message in menu mode. Returns { handoff } like the AI agent. */
export async function handleMenuMessage(text, ctx) {
  ctx.now ||= new Date();
  const { action } = route(text);
  let m;
  try {
    if (action === "menu") await ctx.send(mainMenu(ctx.member, greetingFor(ctx.member)));
    else if (action === "day_today") await showDay(isoDate(ctx.now), ctx);
    else if (action === "day_tomorrow") await showDay(addDays(isoDate(ctx.now), 1), ctx);
    else if ((m = action.match(/^day_(\d{4}-\d{2}-\d{2})$/))) await showDay(m[1], ctx);
    else if (action === "days") await dayPicker(ctx);
    else if ((m = action.match(/^cls_(\d{4}-\d{2}-\d{2})_(\d+)$/))) await showClass(m[1], m[2], ctx);
    else if (action === "my_membership") await myMembership(ctx);
    else if (action === "prices") await priceMenu(ctx);
    else if ((m = action.match(/^kind_(\w+)$/))) await showKind(m[1], ctx);
    else if ((m = action.match(/^buy_(\d+)$/))) await showPlan(m[1], ctx);
    else if (action === "address") await address(ctx);
    else if (action === "trial") await trial(ctx);
    else if (action === "human") {
      await ctx.send({ text: `קיבלנו 🙏 מישהו מהצוות יחזור אליך כאן בהקדם.${ctx.member?.arbox ? "" : "\nאפשר לכתוב כבר עכשיו שם ומה מעניין אותך."}` });
      return { handoff: true };
    } else await ctx.send(mainMenu(ctx.member, greetingFor(ctx.member)));
  } catch (err) {
    console.error("menu error", err);
    await ctx.send({ text: "אופס, לא הצלחתי לבדוק את זה כרגע. נסו שוב עוד רגע 🙏", options: [{ id: "menu", title: "תפריט ראשי" }] });
  }
  return { handoff: false };
}
