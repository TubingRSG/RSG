/* =====================================================================
   RSG — Comptabilité › sous-onglet « Synthèse » : rentabilité de chaque chantier
   Pour un chantier (nom utilisé dans le pointage et sur les factures / tickets) :
     prix vendu HT  (devis lié + avenants non refusés, ou prix saisi à la main)
   − achats        (factures / tickets de l'onglet Comptabilité avec ce chantier)
   − charges sociales : revente × taux revente + prestation × taux prestation
                        (la répartition revente / prestation est décidée chantier par chantier)
   = bénéfice net, avec le temps passé (jours, heures, personnes) venant du pointage.
   Ordre du calcul : prix vendu HT − charges sociales (sur le chiffre d'affaires)
   − factures / tickets HT − coût des autres personnes = bénéfice net,
   puis ce que gagne RSG : bénéfice net ÷ jours RSG et ÷ heures RSG.
   Données : collection « compta_synthese » — une fiche par chantier
   { nom, devisId, prix, vente, presta, couts: { personne: { mode, v } } },
   la fiche « __taux » { vente, presta } et « __tarifs » (dernier tarif de chaque personne).
   ===================================================================== */
"use strict";
(function () {
  const COL = "compta_synthese", TAUX_ID = "__taux", TARIFS_ID = "__tarifs", SANS = "Sans chantier indiqué";
  const MODES = { forfait: "Forfait", jour: "Par jour", heure: "Par heure" };
  const isRSG = n => key(n) === "rsg";
  const TAUX_DEF = { vente: 12.3, presta: 25.6 };
  const K = () => window.devisKit;
  const P = () => window.pointageTab;
  const pad = n => String(n).padStart(2, "0");
  const tr = s => String(s ?? "").trim();
  const key = s => norm(tr(s));
  const idOf = nom => "ch_" + (key(nom).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x");
  const r2 = v => Math.round(v * 100) / 100;
  const eur = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
  const money = v => (v == null || !isFinite(v)) ? "—" : eur.format(v);
  const num = s => { const t = String(s ?? "").replace(/\s|€|%/g, "").replace(",", "."); if (t === "") return null; const v = parseFloat(t); return isFinite(v) ? r2(v) : null; };
  const inp = v => v == null ? "" : String(v).replace(".", ",");
  const pct = v => String(v).replace(".", ",") + " %";
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const frMonth = ym => cap(new Date(ym + "-15T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" }));
  const fr = iso => iso ? new Date(iso + "T12:00:00").toLocaleDateString("fr-FR") : "";
  const frDay = iso => cap(new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }));
  const isoToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const addMonths = (ym, n) => { let [y, m] = ym.split("-").map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}`; };
  const mobile = () => matchMedia("(max-width: 760px)").matches;
  const h = n => n + " h", j = n => n + (n > 1 ? " jours" : " jour");

  /* ----------------------------- calculs ----------------------------- */
  const taux = () => { const t = store.get(COL, TAUX_ID) || {}; return { vente: t.vente ?? TAUX_DEF.vente, presta: t.presta ?? TAUX_DEF.presta }; };
  const conf = nom => store.get(COL, idOf(nom)) || null;
  const htOf = d => K().calc(d).ht;
  const firstLine = d => { const l = tr(String((d.lignes || []).find(x => tr(x.d))?.d || "").split("\n")[0]); return l.length > 55 ? l.slice(0, 53) + "…" : l; };
  const devisLabel = d => `${d.numero || "Devis"} · ${tr(d.client?.nom) || "client ?"}${tr(d.client?.ref) ? " · " + tr(d.client.ref) : ""}${firstLine(d) ? " — " + firstLine(d) : ""}`;
  const STATUT = { brouillon: "Brouillon", envoye: "Envoyé", accepte: "Accepté", refuse: "Refusé" };
  // mini description du devis lié : ses premières lignes, son montant, et un bouton pour l'ouvrir
  const devisMini = d => {
    const ls = (d.lignes || []).filter(l => tr(l.d)), more = ls.length - 3;
    return `<div class="sy-dvmini">
      <div class="h"><b>Devis ${esc(d.numero)}</b><span class="st st-${d.statut || "brouillon"}">${STATUT[d.statut] || "Brouillon"}</span><small>du ${fr(d.date)}</small></div>
      <ul>${ls.slice(0, 3).map(l => `<li>${esc(tr(String(l.d).split("\n")[0]))}</li>`).join("")}${more > 0 ? `<li class="more">+ ${more} autre${more > 1 ? "s" : ""} ligne${more > 1 ? "s" : ""}</li>` : ""}</ul>
      <button class="btn" data-sy-opendv="${d.id}">Ouvrir le devis ↗</button></div>`;
  };

  // devis proposé automatiquement : le nom du chantier se retrouve dans le nom du client du devis
  function guessDevis(nom) {
    const k = key(nom); if (k.length < 3) return null;
    const ok = store.list("devis").filter(d => d.statut !== "refuse" && key(d.client?.nom).split(/[^a-z0-9]+/).includes(k));
    ok.sort((a, b) => (b.statut === "accepte") - (a.statut === "accepte") || String(b.date).localeCompare(String(a.date)));
    return ok[0]?.id || null;
  }
  // devis relié depuis le pointage (client + chantier d'un devis) : le plus utilisé pour ce chantier
  function devisFromPointage(nom) {
    const n = new Map(), k = key(nom);
    for (const d of store.list("pointage")) for (const e of Object.values(d.h || {}))
      if (e?.d && key(e.c) === k && store.get("devis", e.d)) n.set(e.d, (n.get(e.d) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  }
  function linkedDevis(nom) {
    const c = conf(nom);
    if (c && c.devisId !== undefined) return { id: c.devisId || null, auto: false };
    const p = devisFromPointage(nom); if (p) return { id: p, auto: false, pointage: true };
    const byNum = store.list("devis").find(d => d.numero && key(nom).includes(key(d.numero))); if (byNum) return { id: byNum.id, auto: false };
    return { id: guessDevis(nom), auto: true };
  }

  // toutes les infos d'un chantier (depuis le début)
  function stats(nom) {
    const c = conf(nom) || {}, link = linkedDevis(nom), dv = link.id ? store.get("devis", link.id) : null;
    const avs = dv ? store.list("avenants").filter(a => a.devisId === dv.id && a.statut !== "refuse") : [];
    const devisHT = dv ? r2(htOf(dv)) : null, avHT = r2(avs.reduce((s, a) => s + htOf(a), 0));
    const calcPrix = dv ? r2(devisHT + avHT) : null;
    const prix = c.prix != null ? c.prix : calcPrix;
    const facts = dv ? store.list("factures").filter(f => f.devisId === dv.id) : [];
    const fHT = f => r2(htOf(f) - (K().num(f.deduit) || 0) / (1 + (f.tva ?? 0.2)));
    const facture = r2(facts.reduce((s, f) => s + fHT(f), 0)), encaisse = r2(facts.filter(f => f.statut === "payee").reduce((s, f) => s + fHT(f), 0));
    const temps = P()?.chantierStats ? P().chantierStats(null, nom) : { pers: [], total: 0, nbJours: 0, days: [] };
    const achatsL = store.list("compta").filter(p => key(p.chantier) === key(nom)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const HT = p => window.comptaTab?.htOf ? window.comptaTab.htOf(p) || 0 : (p.ttc || 0) / 1.2;
    const achats = r2(achatsL.reduce((s, p) => s + HT(p), 0)), achatsTTC = r2(achatsL.reduce((s, p) => s + (p.ttc || 0), 0));
    // coût des autres personnes (RSG n'est pas compté : c'est ce qu'il gagne qu'on calcule)
    const tarifs = store.get(COL, TARIFS_ID) || {};
    const pers = temps.pers.map(x => {
      if (isRSG(x.nom)) return { ...x, rsg: true };
      const k = key(x.nom), saved = c.couts?.[k], prop = !saved && tarifs[k] ? tarifs[k] : null, cfg = saved || prop;
      const cout = !cfg || cfg.v == null ? null : r2(cfg.mode === "forfait" ? cfg.v : cfg.mode === "jour" ? cfg.v * x.j : cfg.v * x.h);
      return { ...x, k, mode: cfg?.mode || "heure", v: cfg?.v ?? null, cout, propose: !!prop };
    });
    const autres = pers.filter(x => !x.rsg), manque = autres.filter(x => x.cout == null);
    const coutAutres = r2(autres.reduce((s, x) => s + (x.cout || 0), 0));
    const rsg = pers.find(x => x.rsg) || null;
    const t = taux(), vente = c.vente ?? null, presta = c.presta ?? null;
    const reparti = vente != null || presta != null;
    const cv = reparti ? r2((vente || 0) * t.vente / 100) : null, cp = reparti ? r2((presta || 0) * t.presta / 100) : null;
    const charges = reparti ? r2(cv + cp) : null;
    const apres = prix != null && reparti ? r2(prix - charges) : null;
    const net = apres != null ? r2(apres - achats - coutAutres) : null;
    const ecart = prix != null && reparti ? r2(prix - (vente || 0) - (presta || 0)) : 0;
    return { nom, c, link, dv, avs, devisHT, avHT, calcPrix, prix, manuel: c.prix != null, facts, facture, encaisse, temps, achatsL, achats, achatsTTC,
      pers, autres, manque, coutAutres, rsg, HT,
      t, vente, presta, reparti, cv, cp, charges, apres, net, ecart,
      enc: !!c.encaisse, encLe: c.encaisse ? (c.encaisseLe || null) : null,
      // nom affiché : toujours avec le numéro du devis lié (le chantier reste rangé sous son nom pointé)
      label: dv && !key(nom).includes(key(dv.numero)) ? `${nom} – ${dv.numero}` : nom,
      orphelin: isOrphan(nom, dv?.id, temps.total),  // ancien nom de chantier (doublon) ; un devis vendu sans heures n'en est pas un
      vendu: !!dv && devisVendus().some(d => d.id === dv.id),
      rsgJour: net != null && rsg?.j ? r2(net / rsg.j) : null, rsgHeure: net != null && rsg?.h ? r2(net / rsg.h) : null,
      marge: net != null && prix ? Math.round(net / prix * 1000) / 10 : null };
  }

  // liste des chantiers : pointage + factures / tickets + chantiers déjà réglés ici
  function chantiers() {
    const m = new Map(), add = n => { const k = key(n); if (k && n !== SANS && !m.has(k)) m.set(k, tr(n)); };
    for (const c of (P()?.allChantiers ? P().allChantiers() : [])) add(c.nom);
    for (const p of store.list("compta")) add(p.chantier);
    for (const c of store.list(COL)) if (c.id !== TAUX_ID && c.id !== TARIFS_ID) add(c.nom);
    // devis acceptés ou déjà facturés : toujours dans la liste, même sans heures pointées
    const linked = new Set([...m.values()].map(n => linkedDevis(n).id).filter(Boolean));
    for (const d of devisVendus()) if (!linked.has(d.id)) { const ref = tr(d.client?.ref); add(ref ? `${ref} – ${d.numero}` : d.numero); }
    return [...m.values()];
  }
  function devisVendus() {
    const fac = new Set(store.list("factures").map(f => f.devisId).filter(Boolean));
    return store.list("devis").filter(d => d.statut !== "refuse" && (d.statut === "accepte" || fac.has(d.id)));
  }
  // vrai doublon : aucune heure, et soit pas de devis, soit son devis est déjà suivi par un autre chantier qui a des heures
  function isOrphan(nom, dvId, hours) {
    if (hours) return false;
    if (!dvId || !devisVendus().some(d => d.id === dvId)) return true;
    return chantiers0().some(n => key(n) !== key(nom) && linkedDevis(n).id === dvId && (P()?.chantierStats ? P().chantierStats(null, n).total : 0));
  }
  function chantiers0() {
    const m = new Map(), add = n => { const k = key(n); if (k && n !== SANS && !m.has(k)) m.set(k, tr(n)); };
    for (const c of (P()?.allChantiers ? P().allChantiers() : [])) add(c.nom);
    for (const p of store.list("compta")) add(p.chantier);
    for (const c of store.list(COL)) if (c.id !== TAUX_ID && c.id !== TARIFS_ID) add(c.nom);
    return [...m.values()];
  }
  function activeIn(nom, ym) {
    const t = P()?.chantierStats ? P().chantierStats(ym, nom).total : 0;
    if (t > 0 || store.list("compta").some(p => key(p.chantier) === key(nom) && String(p.date || "").startsWith(ym))) return true;
    const id = linkedDevis(nom).id; if (!id) return false;
    return store.list("factures").some(f => f.devisId === id && String(f.date || "").startsWith(ym));
  }
  // année d'un chantier : date du devis lié, sinon premier jour pointé ou premier achat
  function yearOf(nom) {
    const d = linkedDevis(nom); if (d?.date) return String(d.date).slice(0, 4);
    const f = P()?.chantierStats ? P().chantierStats(null, nom).first || "" : "";
    const a = store.list("compta").filter(p => key(p.chantier) === key(nom)).map(p => p.date || "").filter(Boolean).sort()[0] || "";
    const x = [f, a].filter(Boolean).sort()[0] || "";
    return x ? x.slice(0, 4) : isoToday().slice(0, 4);
  }
  function lastDate(nom) {
    const s = P()?.chantierStats ? P().chantierStats(null, nom).last || "" : "";
    const a = store.list("compta").filter(p => key(p.chantier) === key(nom)).map(p => p.date || "").sort().at(-1) || "";
    return s > a ? s : a;
  }

  async function saveConf(nom, patch) {
    if (!canEdit()) return false;
    try {
      const id = idOf(nom);
      if (store.get(COL, id)) await store.patch(COL, id, patch);
      else await store.create(COL, { nom, ...patch }, id);
      return true;
    } catch (e) { toast(frError(e)); return false; }
  }

  /* ----------------------------- affichage ----------------------------- */
  const S = {
    ym: null, scope: "mois", open: null, year: null,

    html(tab) {
      this.ym ||= isoToday().slice(0, 7);
      this.year ||= isoToday().slice(0, 4);
      if (this.year !== "all" && this.ym.slice(0, 4) !== this.year) this.ym = this.year + this.ym.slice(4);
      const m = mobile();
      if (m && this.open) return this.detail(this.open, true);
      const all = chantiers(), years = [...new Set([isoToday().slice(0, 4), ...all.map(yearOf)])].sort().reverse();
      const list = (this.scope === "tout" ? all.filter(n => this.year === "all" || yearOf(n) === this.year) : all.filter(n => activeIn(n, this.ym)))
        .map(n => stats(n)).sort((a, b) => lastDate(b.nom).localeCompare(lastDate(a.nom)) || a.nom.localeCompare(b.nom, "fr"));
      if (!m && (!this.open || !list.some(s => key(s.nom) === key(this.open)))) this.open = list[0]?.nom || null;
      const t = taux();
      const head = `<div class="sy-bar">
          <div class="cp-mnav">
            <button class="btn" data-sy-mnav="-1" aria-label="Mois précédent" ${this.scope === "tout" ? "disabled" : ""}>‹</button>
            <b>${this.scope === "tout" ? (this.year === "all" ? "Tous les chantiers" : "Chantiers " + this.year) : frMonth(this.ym)}</b>
            <button class="btn" data-sy-mnav="1" aria-label="Mois suivant" ${this.scope === "tout" ? "disabled" : ""}>›</button>
          </div>
          <label class="sy-year"><span>Année</span><select data-sy-year aria-label="Année des chantiers">${years.map(y => `<option value="${y}" ${this.year === y ? "selected" : ""}>${y}</option>`).join("")}<option value="all" ${this.year === "all" ? "selected" : ""}>Toutes</option></select></label>
          <div class="sy-scope"><button data-sy-scope="mois" class="${this.scope === "mois" ? "on" : ""}">Par mois</button><button data-sy-scope="tout" class="${this.scope === "tout" ? "on" : ""}">Tous</button></div>
          <div class="sy-taux">Charges sociales : revente <input data-sy-taux="vente" inputmode="decimal" value="${inp(t.vente)}" aria-label="Taux revente"> % · prestation <input data-sy-taux="presta" inputmode="decimal" value="${inp(t.presta)}" aria-label="Taux prestation"> %</div>
        </div>`;
      const rows = list.length ? list.map(s => this.row(s)).join("")
        : `<div class="dv-card cp-empty"><b>Aucun chantier ${this.scope === "tout" ? (this.year === "all" ? "" : "en " + this.year) : "en " + frMonth(this.ym).toLowerCase()}.</b><span>Un chantier apparaît ici dès qu'il a des heures au pointage ou une facture / un ticket à son nom.</span></div>`;
      const orph = all.filter(n => { const id = linkedDevis(n).id; return isOrphan(n, id, P()?.chantierStats ? P().chantierStats(null, n).total : 0); });
      const mois = this.scope === "mois" ? this.monthBox(all) : orph.length ? `<div class="sy-orphbar"><b>${orph.length} chantier${orph.length > 1 ? "s" : ""} sans heures pointées</b><span>Anciens noms : ouvrez-les pour transférer leurs réglages et factures vers le bon chantier, ou pour les supprimer.</span></div>` : "";
      const hint = this.scope === "mois" ? `<p class="sy-hint">Chantiers travaillés ou avec des achats ce mois-ci. Les chiffres sont ceux du chantier entier, depuis le début.</p>` : "";
      if (m) return head + mois + hint + `<div class="sy-list">${rows}</div>`;
      return head + mois + `<div class="sy-pc"><div><div class="sy-list">${rows}</div>${hint}</div><section class="sy-detail">${this.open ? this.detail(this.open, false) : ""}</section></div>`;
    },

    // synthèse du mois : chiffre d'affaires encaissé ce mois-ci et ce qu'il faut déclarer à l'URSSAF
    monthBox(all) {
      const enc = all.map(n => stats(n)).filter(x => x.enc && x.encLe && x.encLe.startsWith(this.ym));
      const sum = f => r2(enc.reduce((a, x) => a + (f(x) || 0), 0));
      const ca = sum(x => x.prix), v = sum(x => x.vente), p = sum(x => x.presta), cv = sum(x => x.cv), cp = sum(x => x.cp), t = taux();
      const manque = enc.filter(x => !x.reparti).length, mn = frMonth(this.ym).toLowerCase();
      return `<div class="dv-card sy-month">
        <div class="sy-mca"><span>Chiffre d'affaires encaissé en ${mn}</span><b>${money(ca)}</b>
          <small>${enc.length ? `${enc.length} chantier${enc.length > 1 ? "s" : ""} : ${enc.map(x => esc(x.label)).join(", ")}` : "Aucun chantier encaissé ce mois-ci"}</small></div>
        <div class="sy-murs"><span>À déclarer à l'URSSAF pour ${mn}</span>
          <table><thead><tr><th></th><th>Chiffre d'affaires</th><th>Charges</th></tr></thead><tbody>
            <tr><td>Revente (${pct(t.vente)})</td><td>${money(v)}</td><td>${money(cv)}</td></tr>
            <tr><td>Prestation (${pct(t.presta)})</td><td>${money(p)}</td><td>${money(cp)}</td></tr>
            <tr class="tot"><td>Total</td><td>${money(r2(v + p))}</td><td>${money(r2(cv + cp))}</td></tr></tbody></table>
          ${manque ? `<p class="sy-warn">${manque} chantier${manque > 1 ? "s" : ""} encaissé${manque > 1 ? "s" : ""} sans répartition revente / prestation : à compléter.</p>` : ""}</div>
      </div>`;
    },

    row(s) {
      const on = !mobile() && key(s.nom) === key(this.open);
      const res = s.net != null ? `<em class="${s.net < 0 ? "neg" : "pos"}">${money(s.net)}</em>` : s.prix == null ? `<em class="todo">Prix ?</em>` : `<em class="todo">À répartir</em>`;
      return `<button class="sy-row ${on ? "on" : ""}" data-sy-open="${esc(s.nom)}">
        <span class="n"><b><i class="sy-dot ${s.enc ? "ok" : "no"}" title="${s.enc ? "Encaissé" : "Non encaissé"}"></i>${esc(s.label)}</b><small>${s.temps.total ? `${h(s.temps.total)} · ${j(s.temps.nbJours)}` : s.orphelin ? `<i class="sy-old">sans heures</i>` : `<i class="sy-new">${s.facts.length ? "facturé" : "devis accepté"}, pas d'heures</i>`}${s.prix != null ? " · vendu " + money(s.prix) : ""}</small></span>
        ${res}<i>›</i></button>`;
    },

    detail(nom, m) {
      const s = stats(nom), dvs = store.list("devis").sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const T = s.temps;
      return `${m ? `<button class="btn pt-back" data-sy-back>‹ Liste des chantiers</button>` : ""}
      <div class="sy-head"><h2>${esc(s.label)}</h2><span>${T.first ? `Du ${fr(T.first)} au ${fr(T.last)}` : ""}</span>
        <span class="sy-pdfbtns"><button class="btn primary" data-sy-mail>Envoyer en PDF par mail</button><button class="btn" data-sy-pdf>Enregistrer en PDF</button></span></div>
      ${this.voyant(s)}
      ${s.orphelin ? this.orphanBox(s) : ""}

      <div class="dv-card sy-card">
        <h3>1. Prix vendu</h3>
        <label class="sy-line"><span>Devis lié</span>
          <select data-sy-devis><option value="">— Aucun devis —</option>${dvs.map(d => `<option value="${d.id}" ${d.id === s.link.id ? "selected" : ""}>${esc(devisLabel(d))}</option>`).join("")}</select></label>
        ${s.dv ? devisMini(s.dv) : ""}
        ${s.link.auto && s.dv ? `<p class="sy-note">Devis trouvé automatiquement avec le nom du chantier : vérifiez-le.</p>` : ""}
        ${s.link.pointage && s.dv ? `<p class="sy-note">Devis relié depuis le pointage (client + chantier).</p>` : ""}
        ${s.dv ? `<div class="sy-kv"><span>Devis ${esc(s.dv.numero)}</span><b>${money(s.devisHT)} HT</b></div>
          ${s.avs.length ? `<div class="sy-kv"><span>Avenant${s.avs.length > 1 ? "s" : ""} (${s.avs.length})</span><b>${s.avHT < 0 ? "− " : "+ "}${money(Math.abs(s.avHT))} HT</b></div>` : ""}` : ""}
        <label class="sy-line"><span>Prix vendu HT ${s.manuel ? `<button class="cp-link" data-sy-prixauto>reprendre le devis</button>` : ""}</span>
          <input data-sy-prix inputmode="decimal" value="${inp(s.prix)}" placeholder="0,00" class="${s.manuel ? "man" : ""}"></label>
        ${s.dv ? `<p class="sy-note">Facturé : ${money(s.facture)} HT · encaissé : ${money(s.encaisse)} HT</p>` : ""}
      </div>

      <div class="dv-card sy-card">
        <h3>2. Temps passé</h3>
        <div class="sy-big"><div><b>${T.nbJours}</b><span>jour${T.nbJours > 1 ? "s" : ""}</span></div><div><b>${T.total}</b><span>heure${T.total > 1 ? "s" : ""}</span></div><div><b>${T.pers.length}</b><span>personne${T.pers.length > 1 ? "s" : ""}</span></div></div>
        ${s.pers.length ? s.pers.map(p => p.rsg
          ? `<div class="sy-pers"><div class="sy-kv"><span><b>${esc(p.nom)}</b></span><small>${j(p.j)}</small><b>${h(p.h)}</b></div><p class="sy-note">Pas de coût : votre gain est calculé à la fin (par jour et par heure).</p></div>`
          : `<div class="sy-pers"><div class="sy-kv"><span><b>${esc(p.nom)}</b></span><small>${j(p.j)}</small><b>${h(p.h)}</b></div>
              <div class="sy-cout"><div class="sy-mode">${Object.entries(MODES).map(([m, l]) => `<button data-sy-cmode="${m}" data-p="${esc(p.k)}" class="${p.mode === m ? "on" : ""}">${l}</button>`).join("")}</div>
                <label class="sy-tarif"><input data-sy-cval data-p="${esc(p.k)}" inputmode="decimal" value="${inp(p.v)}" placeholder="0,00" aria-label="Tarif de ${esc(p.nom)}"><span>${p.mode === "forfait" ? "€ au total" : p.mode === "jour" ? "€ / jour" : "€ / heure"}</span></label>
                <b class="${p.cout == null ? "todo" : ""}">${p.cout == null ? "Tarif ?" : "= " + money(p.cout)}</b></div>
              ${p.propose ? `<p class="sy-note">Dernier tarif utilisé pour ${esc(p.nom)}, proposé automatiquement.</p>` : ""}
              ${p.mode !== "forfait" && p.v != null ? `<p class="sy-note">${p.mode === "jour" ? `${j(p.j)} × ${money(p.v)}` : `${h(p.h)} × ${money(p.v)}`}</p>` : ""}</div>`).join("")
          : `<p class="sy-note">Aucune heure pointée sur ce chantier.</p>`}
        ${s.autres.length ? `<div class="sy-kv tot"><span>Coût des autres personnes</span><b>${money(s.coutAutres)}</b></div>` : ""}
      </div>

      <div class="dv-card sy-card">
        <h3>3. Factures et tickets du chantier</h3>
        ${s.achatsL.length ? s.achatsL.map(p => `<div class="sy-kv"><span>${esc(frDay(p.date))} · ${esc(p.fournisseur || "—")}</span><small>${money(p.ttc)} TTC</small><b>${money(s.HT(p))} HT</b></div>`).join("")
          + `<div class="sy-kv tot"><span>Total des achats</span><small>${money(s.achatsTTC)} TTC</small><b>${money(s.achats)} HT</b></div>`
          : `<p class="sy-note">Aucune facture ni ticket avec le chantier « ${esc(s.nom)} ». Renseignez le chantier dans « Factures / tickets ».</p>`}
      </div>

      <div class="dv-card sy-card">
        <h3>4. Ce que vous déclarez</h3>
        <p class="sy-note">Sur le prix vendu${s.prix != null ? ` (${money(s.prix)})` : ""}, combien déclarez-vous en revente et en prestation ? Saisissez l'un, l'autre se calcule tout seul.</p>
        <div class="sy-split">
          <label><span>Revente (${pct(s.t.vente)})</span><input data-sy-part="vente" inputmode="decimal" value="${inp(s.vente)}" placeholder="0,00"></label>
          <label><span>Prestation (${pct(s.t.presta)})</span><input data-sy-part="presta" inputmode="decimal" value="${inp(s.presta)}" placeholder="0,00"></label>
        </div>
        ${s.prix != null ? `<div class="sy-quick"><button class="btn" data-sy-all="presta">Tout en prestation</button><button class="btn" data-sy-all="vente">Tout en revente</button>${s.achats && s.prix > s.achats ? `<button class="btn" data-sy-all="achats">Achats en revente, le reste en prestation</button>` : ""}</div>` : ""}
        ${s.reparti && s.ecart ? `<p class="sy-warn">${s.ecart > 0 ? `Il reste ${money(s.ecart)} non répartis` : `La répartition dépasse le prix vendu de ${money(-s.ecart)}`}.</p>` : ""}
      </div>

      <div class="dv-card sy-card sy-res">
        <h3>5. Bénéfice net</h3>
        <div class="sy-kv"><span>Prix vendu HT (chiffre d'affaires)</span><b>${money(s.prix)}</b></div>
        <div class="sy-kv"><span>− Charges sociales revente (${pct(s.t.vente)} de ${money(s.vente || 0)})</span><b>${s.reparti ? "− " + money(s.cv) : "?"}</b></div>
        <div class="sy-kv"><span>− Charges sociales prestation (${pct(s.t.presta)} de ${money(s.presta || 0)})</span><b>${s.reparti ? "− " + money(s.cp) : "?"}</b></div>
        <div class="sy-kv sub"><span>Reste après charges sociales</span><b>${s.apres != null ? money(s.apres) : "?"}</b></div>
        <div class="sy-kv"><span>− Factures et tickets (HT)</span><b>− ${money(s.achats)}</b></div>
        ${s.autres.length ? `<div class="sy-kv"><span>− Autres personnes (${s.autres.map(x => esc(x.nom)).join(", ")})</span><b>− ${money(s.coutAutres)}</b></div>` : ""}
        ${s.manque.length ? `<p class="sy-warn">Tarif manquant pour ${s.manque.map(x => esc(x.nom)).join(", ")} : compté 0 € pour l'instant.</p>` : ""}
        <div class="sy-net ${s.net == null ? "" : s.net < 0 ? "neg" : "pos"}"><span>Bénéfice net</span><b>${s.net != null ? money(s.net) : s.prix == null ? "Indiquez le prix vendu" : "Répartissez revente / prestation"}</b></div>
        ${s.net != null && s.marge != null ? `<p class="sy-note">Soit ${String(s.marge).replace(".", ",")} % du prix vendu.</p>` : ""}
        ${s.net != null && s.rsg ? `<div class="sy-rsg"><span>Ce que gagne RSG sur ce chantier</span>
          <div><b>${money(s.rsgJour)}</b><small>par jour (${j(s.rsg.j)})</small></div>
          <div><b>${money(s.rsgHeure)}</b><small>par heure (${h(s.rsg.h)})</small></div></div>` : ""}
      </div>`;
    },

    // ancien chantier (plus d'heures pointées) : transférer ses réglages et ses factures / tickets, ou le supprimer
    orphanBox(s) {
      const targets = chantiers().filter(n => key(n) !== key(s.nom) && (P()?.chantierStats ? P().chantierStats(null, n).total : 0)).sort((a, b) => a.localeCompare(b, "fr"));
      const nP = s.achatsL.length, hasConf = !!store.get(COL, idOf(s.nom));
      return `<div class="dv-card sy-orph">
        <b>Aucune heure pointée sur « ${esc(s.nom)} »</b>
        <span>Si c'est un ancien nom de chantier (doublon), transférez-le vers le bon chantier ou supprimez-le.</span>
        <span>${[hasConf ? "des réglages (devis, prix, répartition, encaissement…)" : "", nP ? `${nP} facture${nP > 1 ? "s" : ""} / ticket${nP > 1 ? "s" : ""}` : ""].filter(Boolean).join(" et ") || "Rien d'enregistré"} ${hasConf || nP ? "y " + (hasConf && nP || nP > 1 ? "sont" : "est") + " encore rattaché" + (hasConf && nP || nP > 1 ? "s" : "") + "." : ""}</span>
        ${targets.length ? `<label class="sy-line"><span>Transférer vers le bon chantier</span>
          <select data-sy-target><option value="">— Choisir le chantier —</option>${targets.map(n => `<option>${esc(n)}</option>`).join("")}</select></label>
          <button class="btn primary" data-sy-move>Transférer et retirer « ${esc(s.nom)} »</button>` : ""}
        <button class="btn danger" data-sy-drop ${nP ? "disabled" : ""}>Supprimer de la synthèse</button>
        ${nP ? `<p class="sy-note">Pour supprimer, transférez d'abord ses factures / tickets (ou changez leur chantier dans « Factures / tickets »).</p>` : `<p class="sy-note">Supprime seulement ses réglages dans la Synthèse. Aucun pointage n'est touché.</p>`}
      </div>`;
    },
    async moveTo(from, to, tab) {
      if (!canEdit() || !to) return;
      try {
        const src = store.get(COL, idOf(from)), dst = store.get(COL, idOf(to)) || {}, p = {};
        if (src) {                                   // le chantier gardé garde ses propres réglages ; on complète seulement ce qui manque
          for (const k of ["devisId", "prix", "vente", "presta", "encaisse", "encaisseLe", "paiement"]) if (dst[k] === undefined && src[k] !== undefined) p[k] = src[k];
          if (src.couts) p.couts = { ...src.couts, ...(dst.couts || {}) };
          if (Object.keys(p).length) await saveConf(to, p);
        }
        const pieces = store.list("compta").filter(x => key(x.chantier) === key(from));
        for (const x of pieces) await store.patch("compta", x.id, { chantier: to });
        if (src) await store.remove(COL, src.id);
        toast(`« ${from} » transféré vers « ${to} »${pieces.length ? ` (${pieces.length} facture${pieces.length > 1 ? "s" : ""} / ticket${pieces.length > 1 ? "s" : ""})` : ""}`);
        this.open = to;
      } catch (e) { toast(frError(e)); }
      tab.render(true);
    },
    async drop(nom, btn, tab) {
      if (!canEdit()) return;
      if (!btn.classList.contains("armed")) { btn.classList.add("armed"); btn.textContent = "Confirmer la suppression"; return; }
      try { const c = store.get(COL, idOf(nom)); if (c) await store.remove(COL, c.id); toast(`« ${nom} » retiré de la synthèse`); this.open = null; }
      catch (e) { toast(frError(e)); }
      tab.render(true);
    },

    // voyant d'encaissement : c'est la date d'encaissement qui range le chantier dans la Synthèse annuelle
    voyant(s) {
      return `<div class="sy-enc ${s.enc ? "ok" : "no"}">
        <button class="sy-encbtn" data-sy-enc="${esc(s.nom)}" aria-pressed="${s.enc}"><i class="sy-dot ${s.enc ? "ok" : "no"}"></i>${s.enc ? "Encaissé" : "Non encaissé"}<small>${s.enc ? "toucher si ce n'est pas encore encaissé" : "toucher quand c'est encaissé"}</small></button>
        ${s.enc ? `<label>le <input type="date" data-sy-encle="${esc(s.nom)}" value="${esc(s.encLe || "")}"></label>` : ""}
        ${s.enc && window.comptaRecettes ? `<label class="sy-paie">par ${window.comptaRecettes.modeSel(s.nom, s.c.paiement || "")}</label>` : ""}
      </div>`;
    },
    async toggleEnc(nom, tab) {
      const s = stats(nom);
      if (await saveConf(nom, s.enc ? { encaisse: false } : { encaisse: true, encaisseLe: s.c.encaisseLe || isoToday() }))
        toast(s.enc ? `${nom} : non encaissé` : `${nom} : encaissé aujourd'hui (date modifiable)`);
      tab.render(true);
    },

    /* ----------------------------- PDF ----------------------------- */
    sheet(nom) {
      const s = stats(nom), T = s.temps, L = window.RSG_LOGO_DEVIS || "logo-devis.png", today = new Date().toLocaleDateString("fr-FR");
      const row = (a, b, cls = "") => `<tr class="${cls}"><td>${a}</td><td class="b">${b}</td></tr>`;
      return `<div class="pt pt-pdf"><div class="pt-sheet pt-msheet sy-sheet" style="width:794px">
        <div class="pt-title"><img src="${L}" alt="RSG"><div><b>SYNTHÈSE CHANTIER</b><span>${esc(s.label)}${T.first ? ` · du ${fr(T.first)} au ${fr(T.last)}` : ""}</span></div></div>
        <p class="sy-pdfenc ${s.enc ? "ok" : ""}">${s.enc ? `Encaissé${s.encLe ? " le " + fr(s.encLe) : ""}` : "Non encaissé"}</p>
        <h2>1. Prix vendu</h2>
        <table class="pt-sum sy-t2"><tbody>
          ${s.dv ? row(`Devis n° ${esc(s.dv.numero)} – ${esc(tr(s.dv.client?.nom))}${tr(s.dv.client?.ref) ? " – " + esc(tr(s.dv.client.ref)) : ""}`, money(s.devisHT) + " HT") : ""}
          ${s.avs.length ? row(`Avenant${s.avs.length > 1 ? "s" : ""} (${s.avs.length})`, (s.avHT < 0 ? "− " : "+ ") + money(Math.abs(s.avHT)) + " HT") : ""}
          ${row(`<b>Prix vendu HT</b>${s.manuel ? " (saisi à la main)" : ""}`, money(s.prix))}
          ${s.dv ? row("Facturé / encaissé", `${money(s.facture)} / ${money(s.encaisse)} HT`) : ""}
        </tbody></table>
        <h2>2. Temps passé : ${j(T.nbJours)}, ${h(T.total)}, ${T.pers.length} personne${T.pers.length > 1 ? "s" : ""}</h2>
        <table class="pt-sum sy-t5"><thead><tr><th>Personne</th><th>Jours</th><th>Heures</th><th>Tarif</th><th>Coût</th></tr></thead><tbody>
          ${s.pers.length ? s.pers.map(p => `<tr><td>${esc(p.nom)}</td><td>${p.j}</td><td>${p.h}</td>
            <td>${p.rsg ? "—" : p.v == null ? "?" : p.mode === "forfait" ? "Forfait" : money(p.v) + (p.mode === "jour" ? " / jour" : " / h")}</td>
            <td class="b">${p.rsg ? "gain ci-dessous" : money(p.cout)}</td></tr>`).join("") : `<tr><td colspan="5" class="empty">Aucune heure pointée.</td></tr>`}
        </tbody></table>
        <h2>3. Factures et tickets</h2>
        <table class="pt-sum sy-t4"><thead><tr><th>Date · fournisseur</th><th>TVA</th><th>TTC</th><th>HT</th></tr></thead><tbody>
          ${s.achatsL.length ? s.achatsL.map(p => `<tr><td>${esc(fr(p.date))} · ${esc(p.fournisseur || "—")}</td><td>${String(Math.round((p.tvaTaux ?? 0.2) * 1000) / 10).replace(".", ",")} %</td><td>${money(p.ttc)}</td><td class="b">${money(s.HT(p))}</td></tr>`).join("")
            + `<tr><td><b>Total</b></td><td></td><td class="b">${money(s.achatsTTC)}</td><td class="b">${money(s.achats)}</td></tr>` : `<tr><td colspan="4" class="empty">Aucune facture ni ticket.</td></tr>`}
        </tbody></table>
        <h2>4. Bénéfice net</h2>
        <table class="pt-sum sy-t2"><tbody>
          ${row("Prix vendu HT (chiffre d'affaires)", money(s.prix))}
          ${row(`− Charges sociales revente (${pct(s.t.vente)} de ${money(s.vente || 0)})`, s.reparti ? "− " + money(s.cv) : "?")}
          ${row(`− Charges sociales prestation (${pct(s.t.presta)} de ${money(s.presta || 0)})`, s.reparti ? "− " + money(s.cp) : "?")}
          ${row("<b>Reste après charges sociales</b>", s.apres != null ? money(s.apres) : "?")}
          ${row("− Factures et tickets (HT)", "− " + money(s.achats))}
          ${s.autres.length ? row(`− Autres personnes (${s.autres.map(x => esc(x.nom)).join(", ")})`, "− " + money(s.coutAutres)) : ""}
        </tbody></table>
        <div class="pt-total sy-tot"><span>Bénéfice net${s.marge != null ? ` · ${String(s.marge).replace(".", ",")} % du prix vendu` : ""}</span><b>${s.net != null ? money(s.net) : "à compléter"}</b></div>
        ${s.net != null && s.rsg ? `<div class="sy-pdfrsg">Ce que gagne RSG : <b>${money(s.rsgJour)} par jour</b> (${j(s.rsg.j)}) · <b>${money(s.rsgHeure)} par heure</b> (${h(s.rsg.h)})</div>` : ""}
        <p class="sy-pdffoot">Édité le ${today} · RSG – Réalisations Soudures Générales</p>
      </div></div>`;
    },
    pdfName: nom => `Synthèse chantier ${String(nom).replace(/[\\/:*?"<>|]+/g, "-")} RSG.pdf`,
    async pdf(nom, btn) {
      if (btn) { btn.disabled = true; btn.textContent = "Création du PDF…"; }
      try { await window.devisKit.savePDF({}, { html: this.sheet(nom), name: this.pdfName(nom), title: `Synthèse chantier ${nom}` }); }
      catch (e) { toast(e.message || "PDF impossible."); }
      finally { if (btn) { btn.disabled = false; btn.textContent = "Enregistrer en PDF"; } }
    },
    // même envoi que le Pointage : téléphone → PDF joint directement au mail ; PC → PDF dans Téléchargements + Gmail
    mail(nom) {
      const P = window.pointageTab; if (!P?.pdfMail) return this.pdf(nom);
      return P.pdfMail({ html: this.sheet(nom), name: this.pdfName(nom), title: `Synthèse chantier ${nom}`,
        what: `de la synthèse du chantier ${nom}`, texts: { subject: `Synthèse chantier ${nom} – RSG` } });
    },
    // Sauvegarde (Réglages) : une synthèse par chantier qui a un prix vendu
    exportJobs(p) {
      return chantiers().filter(n => { const d = lastDate(n); return stats(n).prix != null && (!p || (d >= p.from && d <= p.to)); })
        .map(n => ({ path: "Comptabilité/Synthèses chantiers/" + this.pdfName(n), make: () => window.devisKit.makePDF({}, { html: this.sheet(n), title: `Synthèse chantier ${n}` }) }))
        .concat(window.comptaRecettes?.exportJobs ? window.comptaRecettes.exportJobs(p) : []);
    },

    /* ----------------------------- événements ----------------------------- */
    onClick(e, tab) {
      const t = e.target;
      const mn = t.closest("[data-sy-mnav]"); if (mn) { this.ym = addMonths(this.ym, +mn.dataset.syMnav); if (this.year !== "all") this.year = this.ym.slice(0, 4); this.open = mobile() ? null : this.open; return tab.render(); }
      const sc = t.closest("[data-sy-scope]"); if (sc) { this.scope = sc.dataset.syScope; return tab.render(); }
      const op = t.closest("[data-sy-open]"); if (op) { this.open = op.dataset.syOpen; if (mobile()) window.scrollTo(0, 0); return tab.render(); }
      if (t.closest("[data-sy-back]")) { this.open = null; return tab.render(); }
      const pb = t.closest("[data-sy-pdf]"); if (pb) return this.pdf(this.open, pb);
      if (t.closest("[data-sy-move]")) { const to = this.el?.querySelector?.("[data-sy-target]")?.value || tab.el.querySelector("[data-sy-target]")?.value; if (!to) return toast("Choisissez d'abord le bon chantier."); return this.moveTo(this.open, to, tab); }
      const dr = t.closest("[data-sy-drop]"); if (dr) return this.drop(this.open, dr, tab);
      const od = t.closest("[data-sy-opendv]"); if (od) return window.devisTab?.openId(od.dataset.syOpendv);
      if (t.closest("[data-sy-mail]")) return this.mail(this.open);
      const en = t.closest("[data-sy-enc]"); if (en) return this.toggleEnc(en.dataset.syEnc, tab);
      if (t.closest("[data-sy-prixauto]")) return saveConf(this.open, { prix: null }).then(() => tab.render(true));
      const cm = t.closest("[data-sy-cmode]");
      if (cm) return this.setCout(cm.dataset.p, { mode: cm.dataset.syCmode }, tab);
      const all = t.closest("[data-sy-all]");
      if (all) {
        const s = stats(this.open); if (s.prix == null) return;
        const p = all.dataset.syAll === "presta" ? { vente: 0, presta: s.prix } : all.dataset.syAll === "vente" ? { vente: s.prix, presta: 0 }
          : { vente: s.achats, presta: r2(s.prix - s.achats) };
        return saveConf(this.open, p).then(() => tab.render(true));
      }
    },
    async onChange(e, tab) {
      const t = e.target;
      if (t.matches("[data-sy-devis]")) { await saveConf(this.open, { devisId: t.value || "" }); return tab.render(true); }
      if (t.matches("[data-rc-mode]")) return window.comptaRecettes.onChange(e, tab);
      if (t.matches("[data-sy-year]")) { this.year = t.value; this.open = mobile() ? null : this.open; return tab.render(); }
      if (t.matches("[data-sy-prix]")) { const v = num(t.value), s = stats(this.open); await saveConf(this.open, { prix: v != null && v === s.calcPrix ? null : v }); return tab.render(true); }
      if (t.matches("[data-sy-part]")) {
        const s = stats(this.open), k = t.dataset.syPart, o = k === "vente" ? "presta" : "vente", v = num(t.value);
        const p = { [k]: v };
        if (v != null && s.prix != null) p[o] = r2(Math.max(0, s.prix - v));     // l'autre part s'ajuste toute seule : total = prix vendu
        await saveConf(this.open, p); return tab.render(true);
      }
      if (t.matches("[data-sy-encle]")) { if (t.value) await saveConf(t.dataset.syEncle, { encaisseLe: t.value }); return tab.render(true); }
      if (t.matches("[data-sy-cval]")) return this.setCout(t.dataset.p, { v: num(t.value) }, tab);
      if (t.matches("[data-sy-taux]")) {
        const v = num(t.value); if (v == null || v < 0 || v > 100) { toast("Taux invalide."); return tab.render(true); }
        if (!canEdit()) return;
        try {
          const cur = taux(), p = { ...cur, [t.dataset.syTaux]: v };
          if (store.get(COL, TAUX_ID)) await store.patch(COL, TAUX_ID, p); else await store.create(COL, p, TAUX_ID);
          toast("Taux enregistré");
        } catch (x) { toast(frError(x)); }
        return tab.render(true);
      }
    },
    // tarif d'une personne sur ce chantier ; le dernier tarif par jour / par heure est retenu pour les chantiers suivants
    async setCout(k, patch, tab) {
      const s = stats(this.open), p = s.pers.find(x => x.k === k); if (!p) return;
      const cur = { mode: p.mode, v: p.v }, nv = { ...cur, ...patch };
      if (patch.mode && patch.mode !== cur.mode) nv.v = patch.mode === "forfait" ? null : (store.get(COL, TARIFS_ID)?.[k]?.mode === patch.mode ? store.get(COL, TARIFS_ID)[k].v : null);
      const couts = { ...(s.c.couts || {}), [k]: nv };
      if (!(await saveConf(this.open, { couts }))) return;
      if (nv.mode !== "forfait" && nv.v != null) {
        try { const all = { ...(store.get(COL, TARIFS_ID) || {}) }; delete all.id; all[k] = { mode: nv.mode, v: nv.v };
          if (store.get(COL, TARIFS_ID)) await store.patch(COL, TARIFS_ID, { [k]: all[k] }); else await store.create(COL, all, TARIFS_ID); } catch {}
      }
      tab.render(true);
    },
    onKey(e) { if (e.key === "Enter" && e.target.matches("#main .sy input")) e.target.blur(); },
  };

  Object.assign(S, { stats, chantiers, taux, saveConf, money, r2, fr, h, j, pct, frMonth, isoToday, mobile });
  window.comptaSynthese = S;
})();
