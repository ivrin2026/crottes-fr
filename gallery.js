/* crottes.fr : galerie et carte des trouvailles partagées depuis le Crottoscope (Supabase + Leaflet/OpenStreetMap).
   Se charge après forum.js. Utilise A (espèces) et esc() du script principal, au moment de l'appel. */
(function () {
  const sb = window.CROTTES_DB;
  if (!sb) return;
  const $ = s => document.querySelector(s);
  const G = { map: null, layer: null, rows: [], pseudos: {}, me: null, admin: false, started: false, sure: null };
  const url = path => sb.storage.from("finds").getPublicUrl(path).data.publicUrl;
  const SP = () => window.CROTTES_A || [];
  const sp = id => SP().find(a => a.id === id);
  const name = id => { const a = sp(id); return a ? a.n : ""; };
  const e = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fdate = d => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  const POS = { exact: "position précise", approx: "position à 1 km près", none: "position cachée" };

  async function session() {
    let { data } = await sb.auth.getSession();
    if (!data.session) { const r = await sb.auth.signInAnonymously(); if (r.error) throw r.error; data = { session: r.data.session }; }
    return data.session.user.id;
  }

  // ---------- Publication depuis le Crottoscope ----------
  async function share(f, o) {
    const uid = await session();
    const path = `${uid}/${f.id}-${Date.now().toString(36)}.jpg`;
    const up = await sb.storage.from("finds").upload(path, f.blob, { contentType: "image/jpeg" });
    if (up.error) throw up.error;
    const r = f.result || {};
    const verdict = { id: r.id || null, p: Math.round(r.p || 0), alts: (r.alts || []).slice(0, 3), indices: (r.indices || []).slice(0, 4), pas_crotte: !!r.pas_crotte };
    const row = {
      img_path: path, taken_at: new Date(f.date).toISOString(), pos_mode: f.pos ? o.mode : "none",
      lat: f.pos ? f.pos.lat : null, lon: f.pos ? f.pos.lon : null, alt: f.pos ? f.pos.alt : null,
      guess: o.guess || "", note: (o.note || "").slice(0, 500),
      ai: r.mode === "ia" ? verdict : null, cle: r.mode === "cle" ? verdict : null,
    };
    const { data, error } = await sb.from("finds").insert(row).select("id").single();
    if (error) { await sb.storage.from("finds").remove([path]); throw error; }
    if (G.started) load();
    return { id: data.id, path };
  }
  async function unshare(sh) {
    const { error } = await sb.from("finds").delete().eq("id", sh.id);
    if (error) throw error;
    await sb.storage.from("finds").remove([sh.path]);
    if (G.started) load();
  }
  function panel(f) {
    if (!f || !f.blob) return "";
    if (f.shared) return `<div class="gshare done"><b>Publiée dans la galerie.</b> <a href="#carte">Voir la carte des crottes</a> <button type="button" class="linkbtn" data-gun="1">Retirer de la galerie</button></div>`;
    const opts = SP().filter(a => a.id !== "dahut").slice().sort((x, y) => x.n.localeCompare(y.n, "fr"))
      .map(a => `<option value="${a.id}"${f.result && f.result.id === a.id ? "" : ""}>${e(a.n)}</option>`).join("");
    const pos = f.pos
      ? `<fieldset class="gpos"><legend>Sur la carte</legend>
          <label><input type="radio" name="gmode" value="approx" checked> À 1 km près (conseillé)</label>
          <label><input type="radio" name="gmode" value="exact"> Position précise</label>
          <label><input type="radio" name="gmode" value="none"> Ne pas montrer où</label></fieldset>`
      : `<p class="small">Pas de position GPS pour cette photo : elle sera dans la galerie, pas sur la carte.</p>`;
    return `<div class="gshare"><h3>Publier dans la galerie de la Crottosphère</h3>
      <label class="f" for="gguess">Votre avis : c'est une crotte de…</label>
      <select id="gguess"><option value="">Je ne sais pas</option>${opts}</select>
      <label class="f" for="gnote">Un mot sur la trouvaille (facultatif)</label>
      <textarea id="gnote" rows="2" maxlength="500" placeholder="Ex. : sur un rocher au bord du sentier, vers 1 800 m"></textarea>
      ${pos}
      <p class="small">Tout le monde pourra voir la photo, votre avis, l'analyse et la position choisie, sous votre pseudo du forum (sinon « Crottologue anonyme »). Vous pouvez la retirer quand vous voulez. Loup, lynx, ours et loutre : position toujours floutée à 10 km, pour les protéger.</p>
      <button type="button" data-gpub="1">Publier</button></div>`;
  }

  // ---------- Galerie + carte ----------
  async function load() {
    const st = $("#gstate");
    const { data, error } = await sb.from("finds").select("id,author,created_at,taken_at,img_path,pos_mode,lat,lon,alt,guess,note,ai,cle,public").order("created_at", { ascending: false }).limit(300);
    if (error) { st.textContent = "La galerie est indisponible pour le moment."; return; }
    G.rows = data || [];
    const ids = [...new Set(G.rows.map(r => r.author))].filter(id => !(id in G.pseudos));
    if (ids.length) { const { data: p } = await sb.from("profiles").select("id,pseudo").in("id", ids); (p || []).forEach(x => G.pseudos[x.id] = x.pseudo); ids.forEach(id => { if (!(id in G.pseudos)) G.pseudos[id] = null; }); }
    const s = (await sb.auth.getSession()).data.session; G.me = s ? s.user.id : null;
    try { const { data: ad } = await sb.rpc("admin_ids"); G.admin = !!(G.me && (ad || []).map(x => typeof x === "string" ? x : x.admin_ids).includes(G.me)); } catch (x) {}
    const n = G.rows.length, m = G.rows.filter(r => r.lat != null).length;
    st.textContent = n ? `${n} trouvaille${n > 1 ? "s" : ""} partagée${n > 1 ? "s" : ""}, dont ${m} sur la carte.` : "Aucune trouvaille partagée pour l'instant. Prenez une photo avec le Crottoscope, puis touchez « Publier » !";
    render();
  }
  function verdict(r) {
    const v = r.ai || r.cle; if (!v) return "";
    if (v.pas_crotte) return `<span class="tag">${r.ai ? "IA" : "Clé"} : pas une crotte</span>`;
    return v.id ? `<span class="tag ok">${r.ai ? "IA" : "Clé"} : ${e(name(v.id))} ${v.p} %</span>` : "";
  }
  function who(r) {
    const ps = G.pseudos[r.author];
    return ps ? e(ps) + (ps === "Le Grand Crottologue" ? ` <span class="fbadge">Fondateur</span>` : "") : "Crottologue anonyme";
  }
  function card(r) {
    const can = G.me && (G.me === r.author || G.admin);
    const v = r.ai || r.cle || {};
    const pos = r.lat != null ? `<a href="https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lon}#map=${r.pos_mode === "exact" ? 16 : 13}/${r.lat}/${r.lon}">${POS[r.pos_mode]}</a>${r.alt != null ? ` · ${r.alt} m` : ""}` : POS.none;
    return `<article class="ccard" id="g-${r.id}"><img src="${url(r.img_path)}" alt="Trouvaille partagée${v.id ? " : crotte de " + e(name(v.id).toLowerCase()) + " selon l'IA" : ""}" loading="lazy">
      <div class="gtxt"><div>${verdict(r)}</div>
      <p class="small"><b>Avis de ${who(r)} :</b> ${r.guess ? e(name(r.guess)) : "ne sait pas"}</p>
      ${r.note ? `<p class="msg">${e(r.note)}</p>` : ""}
      ${v.indices && v.indices.length ? `<p class="small">${v.indices.map(e).join(" · ")}</p>` : ""}
      <p class="small">${fdate(r.taken_at || r.created_at)} · ${pos}</p>
      ${can ? `<button type="button" class="del" data-gdel="${r.id}">${G.sure === r.id ? "Toucher à nouveau pour supprimer" : "Supprimer"}</button>` : ""}</div></article>`;
  }
  function render() {
    $("#ggrid").innerHTML = G.rows.map(card).join("");
    if (!G.map || !window.L) return;
    G.layer.clearLayers();
    const pts = [];
    G.rows.filter(r => r.lat != null).forEach(r => {
      const v = r.ai || r.cle || {};
      const mk = L.circleMarker([r.lat, r.lon], { radius: r.pos_mode === "exact" ? 7 : 10, color: "#4a2e1b", weight: 2, fillColor: "#f4c430", fillOpacity: .85 });
      mk.bindPopup(`<a href="#g-${r.id}" class="gpop"><img src="${url(r.img_path)}" alt="" width="140"><br><b>${e(v.id ? name(v.id) : "À identifier")}</b>${v.p ? ` · ${v.p} %` : ""}</a><br><small>${fdate(r.taken_at || r.created_at)} · ${POS[r.pos_mode]}</small>`);
      mk.addTo(G.layer); pts.push([r.lat, r.lon]);
    });
    if (pts.length && !G.fitted) { G.map.fitBounds(pts, { maxZoom: 11, padding: [30, 30] }); G.fitted = true; }
  }
  function initMap() {
    if (G.map || !window.L || !$("#gmap")) return;
    G.map = L.map("gmap", { scrollWheelZoom: false }).setView([46.4, 2.4], 5);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">les contributeurs d\'OpenStreetMap</a>' }).addTo(G.map);
    G.layer = L.layerGroup().addTo(G.map);
  }
  async function open() {
    initMap();
    if (G.map) setTimeout(() => G.map.invalidateSize(), 50);
    if (G.started) return;
    G.started = true;
    $("#ggrid").addEventListener("click", async ev => {
      const b = ev.target.closest("[data-gdel]"); if (!b) return;
      const id = b.dataset.gdel;
      if (G.sure !== id) { G.sure = id; render(); return; }
      G.sure = null;
      const r = G.rows.find(x => x.id === id);
      const { error } = await sb.from("finds").delete().eq("id", id);
      if (!error && r) await sb.storage.from("finds").remove([r.img_path]);
      load();
    });
    await load();
    sb.channel("finds").on("postgres_changes", { event: "*", schema: "public", table: "finds" }, () => { clearTimeout(G.t); G.t = setTimeout(load, 500); }).subscribe();
  }
  window.CROTTES_GAL = { share, unshare, panel, open };
})();
