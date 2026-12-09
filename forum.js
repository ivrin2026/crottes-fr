/* crottes.fr : forum public de la Crottosphère et compteur anonyme, branchés sur Supabase.
   Se charge avant le script principal. Sans adresse Supabase dans config.js, ne fait rien. */
(function () {
  const C = window.CROTTES_CONFIG || {};
  if (!C.supabaseUrl || !C.supabaseKey || !window.supabase) return;
  const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  window.CROTTES_DB = sb; // partagé avec gallery.js
  // Compteur anonyme : aucun identifiant, juste « tel jour, tel événement, +1 »
  window.CROTTES_STAT = ev => { sb.rpc("hit", { ev }).then(() => {}, () => {}); };
  // Compteur public « X crottologues sont passés par ici »
  setTimeout(async () => {
    const el = document.getElementById("pubcount"); if (!el) return;
    try {
      const { data } = await sb.rpc("public_counts"); if (!data || !data.crottologues) return;
      const fr = n => Number(n).toLocaleString("fr-FR");
      el.textContent = `${fr(data.crottologues)} crottologue${data.crottologues > 1 ? "s sont passés" : " est passé"} par ici` + (data.photos ? ` · ${fr(data.photos)} crotte${data.photos > 1 ? "s" : ""} analysée${data.photos > 1 ? "s" : ""}` : "");
      el.hidden = false;
    } catch (e) {}
  }, 1200);
  // IA du Crottoscope : un compte anonyme suffit (créé en silence), le serveur limite les photos par jour.
  window.CROTTES_IA = async payload => {
    let { data } = await sb.auth.getSession();
    if (!data.session) { const r = await sb.auth.signInAnonymously(); if (r.error) throw new Error("http401"); }
    const { data: o, error } = await sb.functions.invoke("identify", { body: payload });
    if (error) { const st = error.context && error.context.status; throw new Error(st === 429 ? "rate" : "http" + (st || 0)); }
    return o;
  };

  const CATS = [["deb", "Débats"], ["id", "Identification"], ["trouv", "Trouvailles"], ["anec", "Anecdotes"], ["hors", "Hors-piste"]];
  const CN = Object.fromEntries(CATS);
  const S = { started: false, uid: null, me: null, admins: new Set(), isAdmin: false, cat: "", topics: [], open: null, replies: [] };
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toast = t => { const e = $("#toast"); if (!e) return; e.textContent = t; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), 3500); };
  const fdate = t => t ? new Date(t).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
  const okImg = u => typeof u === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u);
  const errMsg = e => {
    const m = (e && (e.message || e.error_description)) || "";
    if (/réservé|Doucement/.test(m)) return m;
    if (/duplicate key|unique/i.test(m)) return "Ce pseudo est déjà pris, choisissez-en un autre.";
    if (/rate limit/i.test(m)) return "Trop de demandes d'un coup, réessayez dans un moment.";
    return "Ça n'a pas marché. Vérifiez votre connexion et réessayez.";
  };

  function who(id, pseudo) {
    const founder = S.admins.has(id);
    return `<span class="who${founder ? " founder" : ""}">${esc(founder ? "Le Grand Crottologue" : (pseudo || "Un crottologue"))}${founder ? ' <span class="fbadge">Fondateur</span>' : ""}</span>`;
  }

  function shrink(file) {
    return new Promise((ok, ko) => {
      const r = new FileReader();
      r.onload = () => {
        const im = new Image();
        im.onload = () => {
          const m = 900, k = Math.min(1, m / Math.max(im.width, im.height));
          const c = document.createElement("canvas");
          c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
          c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          let q = .72, u = c.toDataURL("image/jpeg", q);
          while (u.length > 280000 && q > .3) { q -= .12; u = c.toDataURL("image/jpeg", q); }
          ok(u);
        };
        im.onerror = ko; im.src = r.result;
      };
      r.onerror = ko; r.readAsDataURL(file);
    });
  }

  // ---------- Barre de compte ----------
  function renderAccount() {
    const box = $("#faccount");
    if (!box) return;
    if (S.me) {
      box.innerHTML = `<p>Vous écrivez en tant que ${who(S.uid, S.me.pseudo)}. <button type="button" class="linkbtn" id="fout">Se déconnecter</button></p>`;
      $("#fout").onclick = async () => {
        if (!S.isAdmin && !confirmOut()) return;
        await sb.auth.signOut(); S.uid = null; S.me = null; S.isAdmin = false; renderAccount(); renderTopics();
      };
    } else {
      box.innerHTML = `<div class="fjoin">
        <label class="f" for="fpseudo">Pour écrire, choisissez un pseudo</label>
        <div class="frow"><input id="fpseudo" maxlength="30" placeholder="Ex. : Marmotte du Vercors"><button type="button" id="fjoin">Entrer dans la Crottosphère</button></div>
        <p class="small">Pas d'e-mail ni de mot de passe : votre compte reste sur cet appareil. Pas de nom réel, svp.</p>
        <details class="fadmin"><summary>Je suis le fondateur</summary>
          <div class="frow"><input id="femail" type="email" placeholder="Votre e-mail"><button type="button" class="alt" id="flink">Recevoir le lien de connexion</button></div>
        </details></div>`;
      $("#fjoin").onclick = join;
      $("#flink").onclick = async () => {
        const email = $("#femail").value.trim(); if (!email) return;
        const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + "/#forum" } });
        toast(error ? errMsg(error) : "Lien envoyé ! Ouvrez l'e-mail sur cet appareil.");
      };
    }
    $("#fnew").hidden = !S.me;
  }
  function confirmOut() {
    const b = $("#fout");
    if (b.dataset.sure) return true;
    b.dataset.sure = "1"; b.textContent = "Sûr ? Sans e-mail, ce pseudo sera perdu. Toucher à nouveau pour confirmer";
    return false;
  }

  async function join() {
    const pseudo = $("#fpseudo").value.trim().replace(/\s+/g, " ");
    if (pseudo.length < 2) { toast("Un pseudo d'au moins 2 lettres."); return; }
    const bt = $("#fjoin"); bt.disabled = true;
    try {
      if (!S.uid) {
        const { data, error } = await sb.auth.signInAnonymously();
        if (error) throw error;
        S.uid = data.user.id;
      }
      const { error } = await sb.from("profiles").upsert({ id: S.uid, pseudo }).select().single();
      if (error) throw error;
      S.me = { pseudo };
      renderAccount(); renderTopics();
      toast("Bienvenue dans la Crottosphère !");
    } catch (e) { toast(errMsg(e)); }
    bt.disabled = false;
  }

  async function loadMe() {
    const { data } = await sb.auth.getSession();
    S.uid = data.session ? data.session.user.id : null;
    S.me = null;
    if (S.uid) {
      const { data: p } = await sb.from("profiles").select("pseudo").eq("id", S.uid).maybeSingle();
      if (p) S.me = p;
    }
    S.isAdmin = !!(S.uid && S.admins.has(S.uid));
    // Le fondateur connecté par e-mail reçoit son profil automatiquement
    if (S.isAdmin && !S.me) {
      const { error } = await sb.from("profiles").upsert({ id: S.uid, pseudo: "Le Grand Crottologue" });
      if (!error) S.me = { pseudo: "Le Grand Crottologue" };
    }
    renderAccount();
    if (S.isAdmin) loadStats();
  }

  // ---------- Sujets ----------
  function renderCats() {
    $("#fcats").innerHTML = [["", "Tous"], ...CATS].map(c => `<button type="button" data-c="${c[0]}" aria-pressed="${S.cat === c[0]}">${c[1]}</button>`).join("");
    $("#fcats").querySelectorAll("button").forEach(b => b.onclick = () => { S.cat = b.dataset.c; renderCats(); renderTopics(); });
  }

  async function loadTopics() {
    const { data, error } = await sb.from("topics").select("id,cat,title,body,img,created_at,author,profiles(pseudo)").order("created_at", { ascending: false }).limit(200);
    if (error) { $("#fstate").textContent = "Le forum est indisponible pour le moment."; return; }
    $("#fstate").textContent = "";
    S.topics = data || [];
    if (S.open && !S.topics.some(t => t.id === S.open)) S.open = null;
    renderTopics();
  }
  async function loadReplies() {
    if (!S.open) { S.replies = []; return; }
    const { data } = await sb.from("replies").select("id,body,created_at,author,profiles(pseudo)").eq("topic_id", S.open).order("created_at").limit(500);
    S.replies = data || [];
  }

  function canDel(author) { return S.isAdmin || (S.uid && author === S.uid); }

  function renderTopics() {
    const L = S.topics.filter(t => !S.cat || t.cat === S.cat);
    const list = $("#flist");
    if (!L.length) {
      list.innerHTML = `<p class="empty">${S.topics.length ? "Rien dans cette catégorie pour l'instant." : "Aucun sujet pour l'instant. Lancez la première discussion de la Crottosphère !"}</p>`;
      return;
    }
    list.innerHTML = L.map(t => {
      const open = S.open === t.id;
      const p = t.profiles || {};
      return `<article class="topic"><button type="button" class="th" data-t="${t.id}" aria-expanded="${open}"><span class="tt">${esc(t.title)}</span><span class="tm">${esc(CN[t.cat] || "Divers")} · ${who(t.author, p.pseudo)} · ${fdate(t.created_at)}</span></button>${open ? `<div class="tbody"><p class="msg">${esc(t.body)}</p>${okImg(t.img) ? `<img src="${t.img}" alt="Photo jointe au sujet">` : ""}${canDel(t.author) ? `<button type="button" class="del" data-dt="${t.id}">Supprimer ce sujet</button>` : ""}<div>${S.replies.map(r => `<div class="reply"><span class="tm">${who(r.author, (r.profiles || {}).pseudo)} · ${fdate(r.created_at)}</span><p class="msg">${esc(r.body)}</p>${canDel(r.author) ? `<button type="button" class="del" data-dr="${r.id}">Supprimer</button>` : ""}</div>`).join("") || `<p class="small">Pas encore de réponse.</p>`}</div>${S.me ? `<div class="rform"><label class="f" for="r-${t.id}">Répondre</label><textarea id="r-${t.id}" rows="3" maxlength="2000"></textarea><button type="button" data-rf="${t.id}">Envoyer</button></div>` : `<p class="small">Choisissez un pseudo en haut de la page pour répondre.</p>`}</div>` : ""}</article>`;
    }).join("");
    list.querySelectorAll("[data-t]").forEach(b => b.onclick = async () => { const id = +b.dataset.t; S.open = S.open === id ? null : id; await loadReplies(); renderTopics(); });
    list.querySelectorAll("[data-dt]").forEach(b => b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Toucher à nouveau pour supprimer"; return; }
      const { error } = await sb.from("topics").delete().eq("id", +b.dataset.dt);
      if (error) toast(errMsg(error)); else { S.open = null; loadTopics(); }
    });
    list.querySelectorAll("[data-dr]").forEach(b => b.onclick = async () => {
      if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Toucher à nouveau pour supprimer"; return; }
      const { error } = await sb.from("replies").delete().eq("id", +b.dataset.dr);
      if (error) toast(errMsg(error)); else { await loadReplies(); renderTopics(); }
    });
    list.querySelectorAll("[data-rf]").forEach(b => b.onclick = async () => {
      const id = +b.dataset.rf, ta = $("#r-" + id), body = ta.value.trim().slice(0, 2000);
      if (!body) return;
      b.disabled = true;
      const { error } = await sb.from("replies").insert({ topic_id: id, author: S.uid, body });
      b.disabled = false;
      if (error) toast(errMsg(error)); else { ta.value = ""; await loadReplies(); renderTopics(); }
    });
  }

  async function post() {
    const title = $("#ftitle").value.trim().slice(0, 120), body = $("#fbody").value.trim().slice(0, 4000), cat = $("#fcat").value;
    if (title.length < 3 || !body) { toast("Il faut un titre (3 lettres minimum) et un message."); return; }
    const bt = $("#fpost"); bt.disabled = true; bt.textContent = "Envoi…";
    try {
      const f = $("#fimg").files[0];
      const img = f ? await shrink(f) : null;
      const { data, error } = await sb.from("topics").insert({ title, body, cat, author: S.uid, img }).select("id").single();
      if (error) throw error;
      $("#ftitle").value = ""; $("#fbody").value = ""; $("#fimg").value = "";
      S.cat = ""; renderCats(); S.open = data.id; await loadTopics(); await loadReplies(); renderTopics();
      toast("Sujet publié !");
    } catch (e) { toast(errMsg(e)); }
    bt.disabled = false; bt.textContent = "Publier";
  }

  // ---------- Statistiques (fondateur seulement) ----------
  const EV = { install: "Installations (Android, ordinateur)", first_open: "Téléphones ayant ouvert l'appli installée", open_day: "Ouvertures de l'appli (par jour et appareil)", visit_day: "Visites du site (par jour et appareil)" };
  async function loadStats() {
    const box = $("#fstats"); if (!box) return;
    const { data, error } = await sb.from("hits").select("day,ev,n").order("day", { ascending: false }).limit(2000);
    if (error) return;
    const tot = {}, today = new Date().toISOString().slice(0, 10), td = {};
    for (const r of data || []) { tot[r.ev] = (tot[r.ev] || 0) + r.n; if (r.day === today) td[r.ev] = r.n; }
    box.hidden = false;
    box.innerHTML = `<h3>Statistiques (visible par vous seul)</h3><div class="kstats">${Object.keys(EV).map(e => `<div><b>${tot[e] || 0}</b><span>${EV[e]}</span><small>aujourd'hui : ${td[e] || 0}</small></div>`).join("")}</div><p class="small">Compteurs anonymes, sans cookie. L'iPhone ne signale pas l'installation : regardez « téléphones ayant ouvert l'appli installée ».</p>`;
  }

  // ---------- Démarrage ----------
  window.CROTTES_SB = async function init() {
    if (S.started) return; S.started = true;
    $("#fstate").textContent = "Ouverture du forum…";
    const acc = document.createElement("div"); acc.id = "faccount"; acc.className = "faccount";
    $("#fcats").before(acc);
    const st = document.createElement("div"); st.id = "fstats"; st.className = "fstats"; st.hidden = true;
    acc.after(st);
    $("#fcat").innerHTML = CATS.map(c => `<option value="${c[0]}">${c[1]}</option>`).join("");
    $("#fnew").onsubmit = e => e.preventDefault();
    $("#fpost").onclick = post;
    renderCats();
    try { const { data } = await sb.rpc("admin_ids"); S.admins = new Set((data || []).map(x => typeof x === "string" ? x : x.admin_ids)); } catch (e) {}
    await loadMe();
    await loadTopics();
    sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" || ev === "SIGNED_OUT") loadMe().then(renderTopics); });
    let t = null;
    const refresh = () => { clearTimeout(t); t = setTimeout(async () => { await loadTopics(); if (S.open) { await loadReplies(); renderTopics(); } }, 400); };
    sb.channel("forum").on("postgres_changes", { event: "*", schema: "public", table: "topics" }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "replies" }, refresh).subscribe();
  };
})();
