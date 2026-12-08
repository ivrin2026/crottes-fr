// crottes.fr : analyse IA des photos (Supabase Edge Function « identify »).
// La clé ANTHROPIC_API_KEY est un secret Supabase : elle ne quitte jamais ce serveur.
// Chaque appel doit venir d'un appareil connecté (compte anonyme suffit) et passe par ia_take() :
// 10 photos par appareil et par jour, 150 par jour au total.
import Anthropic from "npm:@anthropic-ai/sdk";
import { createClient } from "npm:@supabase/supabase-js@2";

const ORIGINS = ["https://crottes.fr", "https://www.crottes.fr", "http://crottes.fr", "http://www.crottes.fr"];
const MAX_IMAGE_BYTES = 1_500_000;

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") || "";
  const h: Record<string, string> = {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Vary": "Origin",
  };
  const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...h, "content-type": "application/json; charset=utf-8" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return json({ error: "POST uniquement" }, 405);

  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "IA pas encore activée" }, 503);

  const auth = req.headers.get("Authorization") || "";
  const sb = createClient(Deno.env.get("SUPABASE_URL") || "https://xofqconypjhtsfrnmkih.supabase.co", Deno.env.get("SUPABASE_ANON_KEY") || "sb_publishable_yq3BqbmWRG-vy3SeiVfKLw_qr5GYoEU", { global: { headers: { Authorization: auth } } });
  const { data: ok, error: qe } = await sb.rpc("ia_take");
  if (qe) return json({ error: "connexion requise" }, 401);
  if (!ok) return json({ error: "trop de demandes" }, 429);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "JSON invalide" }, 400); }
  const { image, hints = {}, lat, lon, species = [] } = body || {};
  if (typeof image !== "string" || !image) return json({ error: "image manquante" }, 400);
  if (image.length * 0.75 > MAX_IMAGE_BYTES) return json({ error: "image trop lourde" }, 413);

  const list = species.slice(0, 40).map((s: any) =>
    `${String(s.id).slice(0, 20)} (${String(s.n).slice(0, 40)}) : ${String(s.taille).slice(0, 80)}. ${String(s.forme).slice(0, 200)} Contenu : ${String(s.cont).slice(0, 160)}`
  ).join("\n");
  const ids = new Set(species.map((s: any) => String(s.id)));
  const hintText = Object.entries(hints).filter(([, v]) => v).map(([k, v]) => `${k}=${String(v).slice(0, 20)}`).join(", ") || "aucun";
  const where = Number.isFinite(lat) && Number.isFinite(lon) ? `Position approximative : ${lat.toFixed(2)}, ${lon.toFixed(2)}.` : "Position inconnue.";

  const prompt = `Tu es le moteur d'identification de crottes.fr, un site drôle mais rigoureux sur les crottes d'animaux sauvages et familiers en France : montagne, forêt et jardin.
Regarde la photo et dis de quel animal vient la crotte, parmi cette liste uniquement :
${list}

Indices donnés par l'utilisateur (forme, longueur s/m/l, contenu, lieu) : ${hintText}. ${where}
Sois honnête : la confiance dépasse rarement 70 %. Tiens compte de l'échelle si un objet est visible, et de la région si la position est connue. Si l'image ne montre pas de crotte, dis-le.
Réponds UNIQUEMENT avec un objet JSON, sans texte autour :
{"pas_crotte":false,"raison":"","id":"<id>","p":<0-100>,"alts":[{"id":"<id>","p":<0-100>}],"indices":["2 à 4 indices visuels courts, en français"],"blague":"une blague courte, potache mais pas vulgaire, en français"}`;

  const client = new Anthropic({ apiKey: key });
  try {
    const response: any = await client.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
        { type: "text", text: prompt },
      ] }],
    } as any);
    if (response.stop_reason === "refusal") return json({ error: "refus" }, 422);
    const text = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return json({ error: "réponse illisible" }, 502);
    const o = JSON.parse(m[0]);
    const pct = (x: unknown) => Math.max(0, Math.min(100, Number(x) || 0));
    return json({
      pas_crotte: !!o.pas_crotte,
      raison: String(o.raison || "").slice(0, 300),
      id: ids.has(String(o.id)) ? String(o.id) : null,
      p: pct(o.p),
      alts: (Array.isArray(o.alts) ? o.alts : []).filter((a: any) => ids.has(String(a.id))).slice(0, 3).map((a: any) => ({ id: String(a.id), p: pct(a.p) })),
      indices: (Array.isArray(o.indices) ? o.indices : []).slice(0, 4).map((s: unknown) => String(s).slice(0, 120)),
      blague: String(o.blague || "").slice(0, 240),
    });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "trop de demandes" }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "clé API invalide" }, 500);
    if (e instanceof Anthropic.APIError) return json({ error: `IA indisponible (${e.status})` }, 502);
    if (e instanceof SyntaxError) return json({ error: "réponse illisible" }, 502);
    return json({ error: "erreur serveur" }, 500);
  }
});
