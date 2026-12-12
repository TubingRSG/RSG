/* =====================================================================
   RSG — verrou par schéma (comme sur un téléphone)
   Protège les onglets « Création de devis », « Création de facture » et
   « Comptabilité », ainsi que la sauvegarde PDF des Réglages (qui contient
   les prix). Un seul schéma pour tout, le même sur le PC et le téléphone.
   • Une fois dessiné, il reste valable 5 minutes ; le délai repart à chaque
     action dans un onglet protégé. Fermer l'application reverrouille.
   • Le schéma est enregistré dans la base sous forme d'empreinte (jamais en clair) :
     collection « verrou », fiche « schema » { salt, hash }.
   • Schéma oublié : on le remet à zéro avec le mot de passe RSG du compte.
   C'est un verrou d'usage (pour qu'un employé qui pointe ne voie pas les prix),
   pas un chiffrement : les données restent sur l'appareil connecté.
   ===================================================================== */
"use strict";
(function () {
  const PROTECT = ["devis", "factures", "compta"];
  const COL = "verrou", ID = "schema", DUREE = 5 * 60 * 1000, MIN = 4;
  let until = 0, fails = 0, waitUntil = 0;

  const conf = () => { try { return store.get(COL, ID); } catch { return null; } };
  const configured = () => !!conf()?.hash;
  const unlocked = () => Date.now() < until;
  const touch = () => { if (unlocked()) until = Date.now() + DUREE; };

  async function digest(s) {
    try {
      const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
      return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
    } catch {                                     // sans crypto.subtle : empreinte simple
      let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
      for (let i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619); h2 = Math.imul(h2 ^ s.charCodeAt(i), 2246822519); }
      return "f" + (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
    }
  }
  const check = async seq => { const c = conf(); return !!c && (await digest(c.salt + ":" + seq.join("-"))) === c.hash; };
  async function save(seq) {
    const salt = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const doc = { salt, hash: await digest(salt + ":" + seq.join("-")), maj: new Date().toISOString() };
    if (conf()) await store.patch(COL, ID, doc); else await store.create(COL, doc, ID);
  }

  /* ----------------------------- grille de 9 points ----------------------------- */
  // pad(host, onDone(seq)) : dessine la grille ; renvoie { reset(msg, bad) }
  function pad(host, onDone) {
    const S = 270, P = [45, 135, 225], pts = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) pts.push([P[c], P[r]]);
    host.innerHTML = `<svg class="lk-pad" viewBox="0 0 ${S} ${S}" aria-label="Grille du schéma : reliez au moins ${MIN} points">
      <polyline class="lk-line" points=""/><line class="lk-tail" x1="0" y1="0" x2="0" y2="0"/>
      ${pts.map((p, i) => `<circle class="lk-dot" data-i="${i}" cx="${p[0]}" cy="${p[1]}" r="11"/><circle class="lk-hit" cx="${p[0]}" cy="${p[1]}" r="32"/>`).join("")}</svg>`;
    const svg = host.querySelector("svg"), line = svg.querySelector(".lk-line"), tail = svg.querySelector(".lk-tail");
    let seq = [], on = false;
    const xy = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * S / r.width, (e.clientY - r.top) * S / r.height]; };
    const draw = () => {
      line.setAttribute("points", seq.map(i => pts[i].join(",")).join(" "));
      svg.querySelectorAll(".lk-dot").forEach(d => d.classList.toggle("on", seq.includes(+d.dataset.i)));
    };
    const hit = ([x, y]) => {
      const i = pts.findIndex(p => Math.hypot(p[0] - x, p[1] - y) < 30);
      if (i < 0 || seq.includes(i)) return;
      const l = seq[seq.length - 1];                                     // point du milieu traversé : ajouté aussi
      if (l !== undefined) { const m = pts.findIndex(p => p[0] === (pts[l][0] + pts[i][0]) / 2 && p[1] === (pts[l][1] + pts[i][1]) / 2); if (m >= 0 && !seq.includes(m)) seq.push(m); }
      seq.push(i); draw();
    };
    svg.addEventListener("pointerdown", e => { if (Date.now() < waitUntil) return; e.preventDefault(); svg.setPointerCapture(e.pointerId); on = true; seq = []; svg.classList.remove("bad", "ok"); hit(xy(e)); });
    svg.addEventListener("pointermove", e => {
      if (!on) return; const p = xy(e); hit(p);
      const l = seq[seq.length - 1]; if (l !== undefined) { tail.setAttribute("x1", pts[l][0]); tail.setAttribute("y1", pts[l][1]); tail.setAttribute("x2", p[0]); tail.setAttribute("y2", p[1]); }
    });
    const end = () => { if (!on) return; on = false; tail.setAttribute("x2", tail.getAttribute("x1")); tail.setAttribute("y2", tail.getAttribute("y1")); if (seq.length) onDone(seq.slice()); };
    svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
    return { reset(bad) { svg.classList.toggle("bad", !!bad); svg.classList.toggle("ok", bad === false); setTimeout(() => { seq = []; draw(); svg.classList.remove("bad", "ok"); }, bad === undefined ? 0 : 650); } };
  }

  /* ------------- écran verrouillé / création du schéma (dans la page) ------------- */
  // flow : "open" (déverrouiller) | "create" (premier schéma) | "change" (ancien puis nouveau)
  function screen(el, { title, flow, onOk, onCancel }) {
    let step = flow === "create" ? "new1" : "old", first = null;
    const txt = () => ({ old: flow === "change" ? "Dessinez votre schéma actuel" : "Dessinez votre schéma pour ouvrir",
      new1: `Dessinez votre nouveau schéma (au moins ${MIN} points)`, new2: "Dessinez-le une 2ᵉ fois pour confirmer" })[step];
    el.innerHTML = `<div class="lk"><div class="lk-card">
        <div class="lk-ico">🔒</div><h2>${esc(title)}</h2>
        <p class="lk-msg" id="lkMsg">${txt()}</p>
        <div id="lkPad"></div>
        <p class="lk-err" id="lkErr" role="alert"></p>
        <div class="lk-act">
          ${flow !== "create" && step === "old" ? `<button class="btn" data-lk-forgot>Schéma oublié ?</button>` : ""}
          ${onCancel ? `<button class="btn" data-lk-cancel>Annuler</button>` : ""}
        </div>
        ${flow === "create" ? `<p class="lk-note">Ce schéma protégera Création de devis, Création de facture, Comptabilité et la sauvegarde PDF. Il reste ouvert 5 minutes après chaque utilisation.</p>` : ""}
      </div></div>`;
    const msg = el.querySelector("#lkMsg"), err = el.querySelector("#lkErr");
    const ui = pad(el.querySelector("#lkPad"), async seq => {
      err.textContent = "";
      if (Date.now() < waitUntil) { ui.reset(true); return; }
      if (step === "old") {
        if (await check(seq)) { fails = 0; ui.reset(false); if (flow === "change") { step = "new1"; msg.textContent = txt(); el.querySelector(".lk-act [data-lk-forgot]")?.remove(); } else setTimeout(onOk, 250); return; }
        fails++; ui.reset(true);
        if (fails >= 5) { waitUntil = Date.now() + 30000; fails = 0; err.textContent = "Trop d'essais : réessayez dans 30 secondes."; }
        else err.textContent = "Schéma incorrect.";
        return;
      }
      if (seq.length < MIN) { ui.reset(true); err.textContent = `Reliez au moins ${MIN} points.`; return; }
      if (step === "new1") { first = seq; step = "new2"; msg.textContent = txt(); ui.reset(false); return; }
      if (seq.join("-") !== first.join("-")) { ui.reset(true); step = "new1"; first = null; msg.textContent = txt(); err.textContent = "Les deux schémas ne sont pas identiques : recommencez."; return; }
      if (!canEdit()) { ui.reset(true); return; }
      try { await save(seq); ui.reset(false); toast("Schéma enregistré"); until = Date.now() + DUREE; setTimeout(onOk, 250); }
      catch (e) { ui.reset(true); err.textContent = frError(e); }
    });
    el.querySelector("[data-lk-cancel]")?.addEventListener("click", onCancel);
    el.querySelector("[data-lk-forgot]")?.addEventListener("click", () => forgot(el, title, onOk, onCancel));
  }

  // schéma oublié : le mot de passe RSG (celui du compte) permet d'en créer un nouveau
  function forgot(el, title, onOk, onCancel) {
    const email = (typeof session !== "undefined" && session?.user?.email) || "";
    el.innerHTML = `<div class="lk"><div class="lk-card">
        <div class="lk-ico">🔑</div><h2>Schéma oublié</h2>
        <p class="lk-msg">Entrez le mot de passe de votre compte RSG${email ? ` (${esc(email)})` : ""} pour créer un nouveau schéma.</p>
        <input type="password" id="lkPass" class="lk-pass" autocomplete="current-password" placeholder="Mot de passe RSG">
        <p class="lk-err" id="lkErr" role="alert"></p>
        <div class="lk-act"><button class="btn" data-lk-back>Retour</button><button class="btn primary" data-lk-pw>Valider</button></div>
      </div></div>`;
    const err = el.querySelector("#lkErr");
    el.querySelector("[data-lk-back]").onclick = () => screen(el, { title, flow: "open", onOk, onCancel });
    const go = async () => {
      const pw = el.querySelector("#lkPass").value; if (!pw) return;
      if (!store.sb?.auth?.signInWithPassword || !email) { err.textContent = "Impossible de vérifier le mot de passe ici (connexion à la base nécessaire)."; return; }
      try {
        const { error } = await store.sb.auth.signInWithPassword({ email, password: pw });
        if (error) { err.textContent = "Mot de passe incorrect."; return; }
        screen(el, { title: "Nouveau schéma", flow: "create", onOk, onCancel });
      } catch (e) { err.textContent = frError(e); }
    };
    el.querySelector("[data-lk-pw]").onclick = go;
    el.querySelector("#lkPass").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  }

  /* ----------------------------- branchement ----------------------------- */
  const L = {
    PROTECT, configured, unlocked,
    needs: t => PROTECT.includes(t?.id) && !unlocked(),
    // remplace l'onglet protégé tant qu'il n'est pas déverrouillé
    gate(t) {
      return { id: t.id, title: t.title, collections: [], gate: true,
        mount(el) { screen(el, { title: configured() ? `${t.title.replace(/­/g, "")} est protégé` : "Créez votre schéma", flow: configured() ? "open" : "create",
          onOk: () => { until = Date.now() + DUREE; showTab(t.id); } }); },
        render() {} };
    },
    // demander le schéma dans une fenêtre (ex. sauvegarde PDF des Réglages) : résout true / false
    ask(title, flow) {
      if (!flow && (unlocked() || !configured())) return Promise.resolve(true);
      return new Promise(res => {
        const d = document.createElement("dialog"); d.className = "lk-dlg"; document.body.appendChild(d);
        const done = v => { d.close(); d.remove(); res(v); };
        screen(d, { title, flow: flow || "open", onOk: () => { until = Date.now() + DUREE; done(true); }, onCancel: () => done(false) });
        d.addEventListener("cancel", e => { e.preventDefault(); done(false); });
        d.showModal();
      });
    },
    lock() { until = 0; },
  };
  // chaque action dans un onglet protégé prolonge les 5 minutes ; à l'expiration, l'onglet se reverrouille
  ["pointerdown", "keydown"].forEach(ev => document.addEventListener(ev, () => { if (typeof current !== "undefined" && PROTECT.includes(current?.id) && !current.gate) touch(); }, true));
  setInterval(() => {
    if (typeof current === "undefined" || !current || current.gate || !PROTECT.includes(current.id) || unlocked() || !configured()) return;
    if (document.querySelector("dialog[open]:not(.lk-dlg)")) return;           // pas pendant une fenêtre ouverte
    showTab(current.id);
  }, 15000);
  window.RSGLock = L;
})();
