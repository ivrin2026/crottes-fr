// Serveur de crottes.fr (un seul Cloudflare Worker) :
//  - sert le site et l'appli (dossier public/),
//  - /api/identify : analyse IA des photos,
//  - /api/event : compteur anonyme (installations, ouvertures, visites),
//  - /stats?k=... : tableau de bord privé des compteurs.
// Reçoit une photo depuis l'appli, demande à Claude de quel animal vient la crotte,
// renvoie un petit JSON. La clé API reste ici, jamais dans l'appli.
import Anthropic from "@anthropic-ai/sdk";

const MAX_IMAGE_BYTES = 1_500_000; // l'appli envoie des JPEG de 1024 px max, ~200 Ko

function cors(env, origin) {
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
  const ok = allowed.length === 0 || allowed.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin || "*" : allowed[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Vary": "Origin",
  };
}
const json = (data, status, headers) =>
  new Response(JSON.stringify(data), { status, headers: { ...headers, "content-type": "application/json; charset=utf-8" } });

async function identify(request, env, ctx) {
    const origin = request.headers.get("Origin") || "";
    const h = cors(env, origin);
    if (request.method === "OPTIONS") return new Response(null, { headers: h });
    if (request.method !== "POST") return json({ error: "POST uniquement" }, 405, h);

    let body;
    try { body = await request.json(); } catch { return json({ error: "JSON invalide" }, 400, h); }
    const { image, hints = {}, lat, lon, species = [] } = body || {};
    if (typeof image !== "string" || !image) return json({ error: "image manquante" }, 400, h);
    if (image.length * 0.75 > MAX_IMAGE_BYTES) return json({ error: "image trop lourde" }, 413, h);

    const list = species.slice(0, 40).map(s =>
      `${String(s.id).slice(0, 20)} (${String(s.n).slice(0, 40)}) : ${String(s.taille).slice(0, 80)}. ${String(s.forme).slice(0, 200)} Contenu : ${String(s.cont).slice(0, 160)}`
    ).join("\n");
    const ids = new Set(species.map(s => String(s.id)));
    const hintText = Object.entries(hints).filter(([, v]) => v).map(([k, v]) => `${k}=${String(v).slice(0, 20)}`).join(", ") || "aucun";
    const where = Number.isFinite(lat) && Number.isFinite(lon) ? `Position approximative : ${lat.toFixed(2)}, ${lon.toFixed(2)}.` : "Position inconnue.";

    const prompt = `Tu es le moteur d'identification de crottes.fr, un site drôle mais rigoureux sur les crottes d'animaux sauvages et familiers en France : montagne, forêt et jardin.
Regarde la photo et dis de quel animal vient la crotte, parmi cette liste uniquement :
${list}

Indices donnés par l'utilisateur (forme, longueur s/m/l, contenu, lieu) : ${hintText}. ${where}
Sois honnête : la confiance dépasse rarement 70 %. Tiens compte de l'échelle si un objet est visible, et de la région si la position est connue. Si l'image ne montre pas de crotte, dis-le.
Réponds UNIQUEMENT avec un objet JSON, sans texte autour :
{"pas_crotte":false,"raison":"","id":"<id>","p":<0-100>,"alts":[{"id":"<id>","p":<0-100>}],"indices":["2 à 4 indices visuels courts, en français"],"blague":"une blague courte, potache mais pas vulgaire, en français"}`;

    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
    try {
      const response = await client.beta.messages.create({
        model: "claude-opus-5-5",
        max_tokens: 2000,
        output_config: { effort: "low" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
            { type: "text", text: prompt },
          ],
        }],
      });
      if (response.stop_reason === "refusal") return json({ error: "refus" }, 422, h);
      const text = response.content.filter(b => b.type === "text").map(b => b.text).join("");
      const m = text.match(/\{[\s\S]*\}/);
      if (!m) return json({ error: "réponse illisible" }, 502, h);
      const o = JSON.parse(m[0]);
      // On ne renvoie que des champs attendus, et des espèces connues de l'appli
      const clean = {
        pas_crotte: !!o.pas_crotte,
        raison: String(o.raison || "").slice(0, 300),
        id: ids.has(String(o.id)) ? String(o.id) : null,
        p: Math.max(0, Math.min(100, Number(o.p) || 0)),
        alts: (Array.isArray(o.alts) ? o.alts : []).filter(a => ids.has(String(a.id))).slice(0, 3)
          .map(a => ({ id: String(a.id), p: Math.max(0, Math.min(100, Number(a.p) || 0)) })),
        indices: (Array.isArray(o.indices) ? o.indices : []).slice(0, 4).map(s => String(s).slice(0, 120)),
        blague: String(o.blague || "").slice(0, 240),
      };
      ctx.waitUntil(count(env, "ia"));
      return json(clean, 200, h);
    } catch (error) {
      if (error instanceof Anthropic.RateLimitError) return json({ error: "trop de demandes" }, 429, h);
      if (error instanceof Anthropic.BadRequestError) return json({ error: "requête refusée" }, 400, h);
      if (error instanceof Anthropic.AuthenticationError) return json({ error: "clé API invalide" }, 500, h);
      if (error instanceof Anthropic.APIError) return json({ error: `IA indisponible (${error.status})` }, 502, h);
      if (error instanceof SyntaxError) return json({ error: "réponse illisible" }, 502, h);
      return json({ error: "erreur serveur" }, 500, h);
    }
}

// ---------- Compteur anonyme ----------
// Aucune donnée personnelle : ni IP, ni identifiant, ni cookie. Juste « tel jour, tel événement, +1 ».
const EVENTS = {
  install: "Installations (Android, ordinateur)",
  first_open: "Appareils ayant ouvert l'appli installée (iPhone compris)",
  open_day: "Ouvertures de l'appli (une par appareil et par jour)",
  visit_day: "Visites du site dans le navigateur (une par appareil et par jour)",
  ia: "Photos analysées par l'IA",
};
let tableReady = false;
async function count(env, ev) {
  if (!env.DB || !(ev in EVENTS)) return;
  if (!tableReady) {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, ev TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, ev))").run();
    tableReady = true;
  }
  const day = new Date().toISOString().slice(0, 10);
  await env.DB.prepare("INSERT INTO hits (day, ev, n) VALUES (?1, ?2, 1) ON CONFLICT (day, ev) DO UPDATE SET n = n + 1").bind(day, ev).run();
}

async function event(request, env, ctx) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const host = new URL(request.url).host;
  const origin = request.headers.get("Origin");
  if (origin && new URL(origin).host !== host) return new Response(null, { status: 403 });
  let ev = "";
  try { ev = String((await request.json()).ev || ""); } catch {}
  if (!(ev in EVENTS)) return new Response(null, { status: 400 });
  ctx.waitUntil(count(env, ev).catch(() => {}));
  return new Response(null, { status: 204 });
}

function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const escH = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function stats(request, env) {
  const k = new URL(request.url).searchParams.get("k") || "";
  if (!env.STATS_KEY || !same(k, env.STATS_KEY)) return new Response("Accès refusé", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
  let rows = [];
  if (env.DB) {
    try { rows = (await env.DB.prepare("SELECT day, ev, n FROM hits WHERE day >= date('now', '-60 days') ORDER BY day DESC").all()).results || []; } catch {}
  }
  let totals = {};
  if (env.DB) {
    try { for (const r of (await env.DB.prepare("SELECT ev, SUM(n) AS n FROM hits GROUP BY ev").all()).results || []) totals[r.ev] = r.n; } catch {}
  }
  const days = [...new Set(rows.map(r => r.day))];
  const cell = (d, e) => (rows.find(r => r.day === d && r.ev === e) || {}).n || 0;
  const keys = Object.keys(EVENTS);
  const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>crottes.fr · statistiques</title>
<style>body{font-family:system-ui,sans-serif;margin:0;padding:20px;background:#fff8e8;color:#2b1a0e}h1{margin:0 0 4px}.k{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:18px 0}
.k div{background:#fff;border:2px solid #4a2e1b;border-radius:14px;padding:12px}.k b{display:block;font-size:30px}.k span{font-size:13px}table{border-collapse:collapse;width:100%;background:#fff;font-size:14px}
th,td{border-bottom:1px solid #e6d6bd;padding:6px 8px;text-align:right}th:first-child,td:first-child{text-align:left}.s{font-size:13px;opacity:.75;max-width:60em}</style></head><body>
<h1>Statistiques de crottes.fr</h1><p class="s">Compteurs anonymes, sans cookie ni identifiant. Les iPhone ne signalent pas l'installation elle-même : pour eux, regardez « appareils ayant ouvert l'appli installée ».</p>
<div class="k">${keys.map(e => `<div><b>${escH(totals[e] || 0)}</b><span>${escH(EVENTS[e])}</span></div>`).join("")}</div>
<h2>60 derniers jours</h2>${days.length ? `<div style="overflow-x:auto"><table><tr><th>Jour</th>${keys.map(e => `<th>${escH(EVENTS[e].split(" (")[0])}</th>`).join("")}</tr>${days.map(d => `<tr><td>${escH(d)}</td>${keys.map(e => `<td>${cell(d, e)}</td>`).join("")}</tr>`).join("")}</table></div>` : "<p>Aucune donnée pour l'instant.</p>"}
</body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" } });
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/identify") return identify(request, env, ctx);
    if (pathname === "/api/event") return event(request, env, ctx);
    if (pathname === "/stats") return stats(request, env);
    return env.ASSETS.fetch(request);
  },
};
