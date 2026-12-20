// Cloudflare Worker version of the bot (free plan, no credit card).
// Free mode by default: menus and buttons, no AI. If ANTHROPIC_API_KEY is set,
// the same bot switches to the Claude-powered assistant.
//
// Only answers incoming messages; it never starts a conversation.
import { createArbox, pickBestUser } from "./src/arbox.js";
import { createWhatsApp, parseIncoming, parseStaffEchoes, webhookTokenOk } from "./src/whatsapp.js";
import { handleMenuMessage } from "./src/menu.js";
import { buildSystemPrompt, handleMessage } from "./src/agent.js";
import gymInfo from "./gym-info.md";

const DAY = 24 * 3600;
const SESSION_IDLE_S = 6 * 3600;
const LIVE_CHAT_MS = 30 * 60 * 1000;
const MEMBER_REFRESH_MS = 12 * 3600 * 1000;

// Workers KV is optional: without it the bot still works (no memory between messages).
const kv = (env) => ({
  async get(key) {
    return env.BOT_KV ? env.BOT_KV.get(key, "json") : null;
  },
  async put(key, value, ttl) {
    if (env.BOT_KV) await env.BOT_KV.put(key, JSON.stringify(value), ttl ? { expirationTtl: Math.max(60, ttl) } : undefined);
  },
});

async function identify(arbox, phone, whatsappName, cached) {
  if (cached && Date.now() - (cached.checkedAt || 0) < MEMBER_REFRESH_MS) return { ...cached, whatsappName };
  try {
    const u = pickBestUser(await arbox.findUsersByPhone(phone));
    const a = u ? { userId: u.user_id, firstName: u.first_name, lastName: u.last_name || "", role: u.user_role || u.user_type || null } : null;
    return { arbox: a, whatsappName, checkedAt: Date.now() };
  } catch (err) {
    console.warn("Arbox lookup failed", err.message);
    return cached ? { ...cached, whatsappName } : { arbox: null, whatsappName, checkedAt: 0 };
  }
}

const cleanGymInfo = () => gymInfo.replace(/<!--[\s\S]*?-->/g, "").split("\n").filter((l) => !l.includes("TODO")).join("\n").trim();

async function processMessage(msg, env, store) {
  const handoffHours = Number(env.HANDOFF_HOURS || 4);
  const conv = (await store.get(`conv:${msg.from}`)) || {};
  if (conv.handoffUntil && conv.handoffUntil > Date.now()) {
    await store.put(`conv:${msg.from}`, { ...conv, lastMessageAt: Date.now() }, 7 * DAY);
    return; // a person from the staff is handling this chat
  }

  const wa = createWhatsApp({ provider: env.WHATSAPP_PROVIDER || "meta", token: env.WHATSAPP_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, baseUrl: env.WHATSAPP_BASE_URL });
  const arbox = createArbox({ apiKey: env.ARBOX_API_KEY });
  wa.markReadAndTyping(msg.id);

  const member = await identify(arbox, msg.from, msg.name, conv.member);
  const send = (reply) => wa.send(msg.from, reply);
  let result;

  if (env.ANTHROPIC_API_KEY) {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const fresh = !conv.lastMessageAt || Date.now() - conv.lastMessageAt > SESSION_IDLE_S * 1000;
    const state = !fresh && conv.state?.messages?.length < 60 ? conv.state : { messages: [], pending: [] };
    result = await handleMessage(state, msg.text, {
      client: new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }),
      model: env.BOT_MODEL || "claude-haiku-5-5",
      effort: env.BOT_EFFORT,
      arbox,
      member,
      system: buildSystemPrompt(cleanGymInfo()),
      send,
      notifyStaff: async (summary) => console.log("HANDOFF", msg.from, summary),
    });
    conv.state = state;
  } else {
    result = await handleMenuMessage(msg.text, { arbox, member, send });
  }

  await store.put(
    `conv:${msg.from}`,
    { ...conv, member, lastMessageAt: Date.now(), ...(result.handoff ? { handoffUntil: Date.now() + handoffHours * 3600 * 1000 } : {}) },
    7 * DAY,
  );
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === "GET") {
      const q = url.searchParams;
      if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === env.WEBHOOK_TOKEN) return new Response(q.get("hub.challenge"));
      return new Response("Savoy WhatsApp bot is running", { status: 200 });
    }
    if (req.method !== "POST") return new Response(null, { status: 405 });

    const fakeReq = { query: Object.fromEntries(url.searchParams), get: (h) => req.headers.get(h) };
    if (!webhookTokenOk(fakeReq, env.WEBHOOK_TOKEN)) return new Response(null, { status: 401 });

    const payload = await req.json().catch(() => null);
    if (!payload) return new Response(null, { status: 400 });
    const store = kv(env);

    // Answer Meta right away; do the work in the background.
    ctx.waitUntil(
      (async () => {
        for (const phone of parseStaffEchoes(payload)) {
          const conv = await store.get(`conv:${phone}`);
          if (conv?.lastMessageAt && Date.now() - conv.lastMessageAt < LIVE_CHAT_MS) {
            await store.put(`conv:${phone}`, { ...conv, handoffUntil: Date.now() + Number(env.HANDOFF_HOURS || 4) * 3600 * 1000 }, 7 * DAY);
          }
        }
        for (const msg of parseIncoming(payload)) {
          if (await store.get(`seen:${msg.id}`)) continue; // Meta retries webhooks
          await store.put(`seen:${msg.id}`, 1, DAY);
          try {
            await processMessage(msg, env, store);
          } catch (err) {
            console.error("Failed to handle message", err);
          }
        }
      })(),
    );
    return new Response("ok");
  },
};
