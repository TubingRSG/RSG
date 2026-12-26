/* =====================================================================
   RSG — onglet « Comptabilité »
   Sous-onglet « Factures / tickets » : prendre en photo une facture ou un
   ticket de caisse (ou ajouter un PDF), noter fournisseur / montant, et tout
   retrouver rangé par mois.
   Données (même table « docs » que le reste de RSG, même identifiant) :
   • « compta »       : la fiche (date, type, fournisseur, montants…) —
                        petite, gardée sur l'appareil comme le reste.
   • « compta_photo » : la photo (ou le PDF) en taille réelle — chargée
                        seulement quand on ouvre la fiche.
   • « compta_mini »  : la vignette de la liste — chargée à l'affichage.
   Les photos ne sont jamais copiées dans la mémoire du téléphone (localStorage),
   pour ne pas la remplir.
   ===================================================================== */
"use strict";
(function () {
  const COL = "compta", PHOTO = "compta_photo", MINI = "compta_mini";
  const MAX_PDF = 4 * 1024 * 1024;
  const TVAS = [0.2, 0.1, 0.055, 0];
  const tvaOf = d => d.tvaTaux ?? 0.2;                                   // anciennes pièces : 20 %
  const htOf = d => d.ttc == null ? null : Math.round(d.ttc / (1 + tvaOf(d)) * 100) / 100;
  const pctTva = t => String(Math.round(t * 1000) / 10).replace(".", ",") + " %";

  const pad = n => String(n).padStart(2, "0");
  const isoToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const addMonths = (ym, n) => { let [y, m] = ym.split("-").map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}`; };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const frMonth = ym => cap(new Date(ym + "-15T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" }));
  const frMonthOnly = ym => cap(new Date(ym + "-15T12:00:00").toLocaleDateString("fr-FR", { month: "long" }));
  const frDay = iso => cap(new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }));
  const frDate = iso => iso ? iso.split("-").reverse().join("/") : "";
  const eur = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
  const money = v => (v == null || v === "" || !isFinite(v)) ? "—" : eur.format(v);
  const num = s => { const t = String(s ?? "").replace(/\s|€/g, "").replace(",", "."); if (t === "") return null; const v = parseFloat(t); return isFinite(v) ? Math.round(v * 100) / 100 : null; };
  const inp = v => v == null ? "" : String(v).replace(".", ",");
  const tr = s => String(s ?? "").trim();
  const mobile = () => matchMedia("(max-width: 760px)").matches;
  const safe = s => String(s).replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();

  /* ---------- accès direct à la base pour les photos (hors cache de l'appareil) ---------- */
  async function insertRaw(col, id, data) {
    const { error } = await store.sb.from("docs").insert({ collection: col, id, data });
    store.check(error);
  }
  async function deleteRaw(col, id) {
    const { error } = await store.sb.from("docs").delete().eq("collection", col).eq("id", id);
    store.check(error);
  }
  async function fetchRaw(col, ids) {
    const out = new Map(), want = new Set(ids);
    for (let i = 0; i < ids.length; i += 40) {
      const part = ids.slice(i, i + 40);
      let q = store.sb.from("docs").select("id,data").eq("collection", col);
      q = q.in ? q.in("id", part) : q;
      const { data, error } = await q;
      store.check(error);
      for (const r of data || []) if (want.has(r.id)) out.set(r.id, r.data);
    }
    return out;
  }

  /* ---------- photos : réduction avant l'envoi ---------- */
  function readAsDataURL(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
  }
  function loadImage(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("image")); i.src = src; });
  }
  function shrink(img, max, q) {
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s)), h = Math.max(1, Math.round(img.naturalHeight * s));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
    return { url: c.toDataURL("image/jpeg", q), w, h };
  }
  // fichier choisi -> { mime, data (dataURL), mini (dataURL ou null), w, h }
  async function prepare(file) {
    if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
      if (file.size > MAX_PDF) throw new Error("Ce PDF est trop lourd (plus de 4 Mo). Prenez plutôt la facture en photo.");
      return { mime: "application/pdf", data: await readAsDataURL(file), mini: null, name: file.name };
    }
    const src = URL.createObjectURL(file);
    try {
      let img;
      try { img = await loadImage(src); } catch { throw new Error("Format d'image non reconnu. Prenez la photo en JPEG ou choisissez un PDF."); }
      const big = shrink(img, 1800, 0.72), mini = shrink(img, 240, 0.6);
      return { mime: "image/jpeg", data: big.url, mini: mini.url, w: big.w, h: big.h };
    } finally { URL.revokeObjectURL(src); }
  }
  const dataToBlob = (url) => { const [h, b] = url.split(","), mime = (h.match(/data:([^;]+)/) || [])[1] || "application/octet-stream";
    const bin = atob(b), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type: mime }); };

  async function saveFile(name, blob) {
    if (window.RSG_SAVE_FILE) return window.RSG_SAVE_FILE(name, blob);
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  // nom du fichier : date fournisseur montant  (ex. « 2026-11-19 Leroy Merlin 45,90 € .jpg »)
  const fileName = d => safe(`${d.date} ${d.fournisseur || "sans fournisseur"}${d.ttc != null ? " " + money(d.ttc).replace(/\u202f|\u00a0/g, " ") : ""}`)
    + (d.photo?.mime === "application/pdf" ? ".pdf" : ".jpg");
  // noms uniques dans un même dossier : « … (2).jpg » si deux pièces se ressemblent
  const uniqueNames = list => { const used = new Set(); return list.map(d => { let n = fileName(d), i = 2;
    while (used.has(n.toLowerCase())) n = fileName(d).replace(/(\.\w+)$/, ` (${i++})$1`); used.add(n.toLowerCase()); return n; }); };

  // dossier de l'ordinateur choisi pour la copie : retenu d'une fois sur l'autre (Edge / Chrome sur PC)
  const idb = (mode, fn) => new Promise((res, rej) => {
    const r = indexedDB.open("rsg-compta", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onerror = () => rej(r.error);
    r.onsuccess = () => { const t = r.result.transaction("kv", mode), q = fn(t.objectStore("kv")); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); };
  });
  const idbGet = k => idb("readonly", s => s.get(k)).catch(() => null);
  const idbSet = (k, v) => idb("readwrite", s => s.put(v, k)).catch(() => null);
  const canCopy = () => typeof window.showDirectoryPicker === "function" && !mobile() && !window.RSG_SAVE_FILE;
  function csv(list, ym) {
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`, n = v => v == null ? "" : String(v).replace(".", ",");
    const names = uniqueNames(list);
    const rows = [["Date", "Fournisseur", "Chantier", "Montant", "Fichier"]]
      .concat(list.map((d, i) => [frDate(d.date), d.fournisseur, d.chantier, n(d.ttc), names[i]]));
    rows.push([], ["", "", `Total ${frMonth(ym).toLowerCase()}`, n(totals(list).ttc), `${list.length} document(s)`]);
    return new Blob(["﻿" + rows.map(r => r.map(q).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  }
  function totals(list) {
    let ttc = 0, ht = 0; for (const d of list) { ttc += d.ttc || 0; ht += htOf(d) || 0; }
    return { ttc: Math.round(ttc * 100) / 100, ht: Math.round(ht * 100) / 100 };
  }

  const tab = {
    id: "compta",
    title: "Compta\u00adbilité",          // coupure possible sur le téléphone
    collections: ["compta", "compta_synthese"],
    el: null, sub: "pieces", ym: null, year: null,
    minis: new Map(), miniWait: new Set(), miniNone: new Set(),
    edit: null,          // fiche ouverte dans la fenêtre : { id?, draft, file? }

    docs() { return store.list(COL); },
    month(ym) {
      return this.docs().filter(d => String(d.date || "").startsWith(ym))
        .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    },

    // Sauvegarde (Réglages) : les photos, rangées par mois, et un récapitulatif par mois
    exportPdf(p) {
      const list = this.docs().filter(d => d.date && (!p || (d.date >= p.from && d.date <= p.to)));
      const months = [...new Set(list.map(d => d.date.slice(0, 7)))].sort();
      const jobs = [];
      for (const ym of months) {
        const dir = `Comptabilité/${ym} ${frMonthOnly(ym)}/`, ml = this.month(ym).filter(d => list.includes(d)), names = uniqueNames(ml);
        jobs.push({ path: dir + `Récapitulatif ${frMonth(ym)}.csv`, make: async () => csv(ml, ym) });
        ml.forEach((d, i) => jobs.push({ path: dir + names[i], make: async () => {
          const r = (await fetchRaw(PHOTO, [d.id])).get(d.id); if (!r?.data) throw new Error("photo absente"); return dataToBlob(r.data); } }));
      }
      return window.comptaSynthese?.exportJobs ? jobs.concat(window.comptaSynthese.exportJobs(p)) : jobs;
    },

    mount(el) {
      this.el = el; this.ym ||= isoToday().slice(0, 7); this.year ||= this.ym.slice(0, 4);
      if (!this.bound) {
        this.bound = true;
        el.addEventListener("click", e => current === this && this.onClick(e));
        el.addEventListener("change", e => current === this && this.sub !== "pieces" && (this.sub === "recettes" ? window.comptaRecettes.onChange(e, this) : window.comptaSynthese.onChange(e, this)));
        el.addEventListener("keydown", e => current === this && this.sub !== "pieces" && window.comptaSynthese.onKey(e));
      }
      this.ensureDialog();
      if (this.dirName === undefined) { this.dirName = null; idbGet("dir").then(h => { this.dirName = h?.name || null; this.render(); }); }
      this.render();
    },

    subtabs() {
      const b = (id, l, s) => `<button role="tab" aria-selected="${this.sub === id}" class="${this.sub === id ? "on" : ""}" data-sub="${id}"><span class="l">${l}</span><span class="s">${s}</span></button>`;
      return `<div class="cp-subtabs" role="tablist" aria-label="Comptabilité">
          ${b("pieces", "Factures / tickets", "Factures")}${b("synthese", "Synthèse chantiers", "Chantiers")}${b("annuel", "Synthèse annuelle", "Année")}${b("recettes", "Livre des recettes", "Recettes")}
        </div>`;
    },

    render(force) {
      if (!this.el || current !== this) return;
      if (this.sub === "synthese" || this.sub === "annuel" || this.sub === "recettes") {
        const a = document.activeElement;      // ne pas effacer une saisie en cours lors de l'actualisation automatique
        if (!force && a && this.el.contains(a) && /^(INPUT|SELECT)$/.test(a.tagName)) return;
        const y = window.scrollY;
        this.el.innerHTML = `<div class="cp">${this.subtabs()}<div class="sy">${this.sub === "annuel" ? window.comptaAnnuel.html(this) : this.sub === "recettes" ? window.comptaRecettes.html(this) : window.comptaSynthese.html(this)}</div></div>`;
        if (force) window.scrollTo(0, y);
        return;
      }
      const ym = this.ym, list = this.month(ym), t = totals(list), cur = ym === isoToday().slice(0, 7), m = mobile();
      this.el.innerHTML = `<div class="cp">
        ${this.subtabs()}
        <div class="cp-bar">
          <div class="cp-mnav">
            <button class="btn" data-mnav="-1" aria-label="Mois précédent">‹</button>
            <b>${frMonth(ym)}</b>
            <button class="btn" data-mnav="1" aria-label="Mois suivant">›</button>
            ${cur ? "" : `<button class="btn" data-today>Mois en cours</button>`}
          </div>
          <div class="cp-add">
            ${m ? `<button class="btn primary cp-cam" data-pick="cam">📷 Prendre en photo</button>
                   <button class="btn" data-pick="file">Galerie ou PDF</button>`
                : `<button class="btn primary" data-pick="file">+ Ajouter une photo ou un PDF</button>`}
            ${!m && (canCopy() || window.RSG_SAVE_FILE) ? `<button class="btn cp-copy" data-copy ${list.length ? "" : "disabled"}>💾 Copier les factures du mois sur l'ordinateur</button>` : ""}
            <button class="btn" data-zip ${list.length ? "" : "disabled"}>${m ? "ZIP du mois" : "Télécharger en ZIP"}</button>
          </div>
          ${!m && this.dirName ? `<div class="cp-dir">Dossier de copie : <b>${esc(this.dirName)}</b> <button class="cp-link" data-chdir>changer</button></div>` : ""}
        </div>
        <div class="cp-layout">
          ${m ? "" : this.yearAside()}
          <section class="cp-main">
            <div class="cp-sum">
              <div><span>Documents</span><b>${list.length}</b></div>
              <div><span>Total TTC</span><b>${money(t.ttc)}</b></div>
              <div><span>Total HT</span><b>${money(t.ht)}</b></div>
            </div>
            ${list.length ? `<div class="cp-grid">${list.map(d => this.card(d)).join("")}</div>`
              : `<div class="dv-card cp-empty"><b>Aucune facture ni ticket en ${frMonth(ym).toLowerCase()}.</b>
                 <span>${m ? "Touchez « 📷 Prendre en photo » : la photo est rangée dans le mois de sa date." : "Ajoutez une photo ou un PDF : il est rangé dans le mois de sa date."}</span></div>`}
          </section>
        </div>
      </div>`;
      this.loadMinis(list);
    },

    yearAside() {
      const y = this.year, all = this.docs();
      const rows = Array.from({ length: 12 }, (_, i) => `${y}-${pad(i + 1)}`).map(ym => {
        const l = all.filter(d => String(d.date || "").startsWith(ym)), t = totals(l);
        return `<button class="cp-mrow ${ym === this.ym ? "on" : ""} ${l.length ? "" : "zero"}" data-ym="${ym}">
          <span>${frMonthOnly(ym)}</span><small>${l.length ? l.length + " doc." : ""}</small><b>${l.length ? money(t.ttc) : "—"}</b></button>`;
      }).join("");
      const yl = all.filter(d => String(d.date || "").startsWith(y)), yt = totals(yl);
      return `<aside class="cp-year">
        <div class="cp-ynav"><button class="btn" data-ynav="-1" aria-label="Année précédente">‹</button><b>${y}</b><button class="btn" data-ynav="1" aria-label="Année suivante">›</button></div>
        <div class="cp-months">${rows}</div>
        <div class="cp-ytot"><span>Total ${y}</span><b>${money(yt.ttc)}</b></div>
      </aside>`;
    },

    card(d) {
      const pdf = d.photo?.mime === "application/pdf", mini = this.minis.get(d.id);
      return `<button class="cp-card" data-open="${d.id}">
        <span class="cp-thumb ${pdf ? "pdf" : ""}" data-mini="${d.id}">${pdf ? "PDF" : mini ? `<img src="${mini}" alt="">` : ""}</span>
        <span class="cp-info">
          <b>${esc(d.fournisseur || "Sans fournisseur")}</b>
          <small>${esc(frDay(d.date))}</small>
          <small>${d.chantier ? "Chantier : " + esc(d.chantier) : "&nbsp;"}</small>
        </span>
        <em>${money(d.ttc)}</em>
      </button>`;
    },

    async loadMinis(list) {
      const ids = list.filter(d => d.photo?.mime !== "application/pdf" && !this.minis.has(d.id) && !this.miniWait.has(d.id) && !this.miniNone.has(d.id)).map(d => d.id);
      if (!ids.length || !store.sb || !store.online) return;
      ids.forEach(id => this.miniWait.add(id));
      try {
        const got = await fetchRaw(MINI, ids);
        for (const id of ids) { const r = got.get(id); if (r?.data) this.minis.set(id, r.data); else this.miniNone.add(id); }
      } catch { /* hors connexion : on réessaiera */ }
      finally { ids.forEach(id => this.miniWait.delete(id)); }
      for (const id of ids) {
        const span = this.el?.querySelector(`[data-mini="${id}"]`), src = this.minis.get(id);
        if (span && src) span.innerHTML = `<img src="${src}" alt="">`;
      }
    },

    onClick(e) {
      const t = e.target;
      const sb = t.closest("[data-sub]"); if (sb) { this.sub = sb.dataset.sub; window.scrollTo(0, 0); return this.render(true); }
      if (this.sub === "synthese") return window.comptaSynthese.onClick(e, this);
      if (this.sub === "annuel") return window.comptaAnnuel.onClick(e, this);
      if (this.sub === "recettes") return window.comptaRecettes.onClick(e, this);
      const mn = t.closest("[data-mnav]"); if (mn) { this.ym = addMonths(this.ym, +mn.dataset.mnav); this.year = this.ym.slice(0, 4); return this.render(); }
      if (t.closest("[data-today]")) { this.ym = isoToday().slice(0, 7); this.year = this.ym.slice(0, 4); return this.render(); }
      const yn = t.closest("[data-ynav]"); if (yn) { this.year = String(+this.year + +yn.dataset.ynav); return this.render(); }
      const ym = t.closest("[data-ym]"); if (ym) { this.ym = ym.dataset.ym; return this.render(); }
      const op = t.closest("[data-open]"); if (op) return this.openExisting(op.dataset.open);
      if (t.closest("[data-zip]")) return this.zipMonth();
      if (t.closest("[data-copy]")) return this.copyMonth(false);
      if (t.closest("[data-chdir]")) return this.copyMonth(true);
      const pk = t.closest("[data-pick]"); if (pk) { if (canEdit()) $(pk.dataset.pick === "cam" ? "#cpCam" : "#cpFile").click(); return; }
    },
    onChange() {},
    // les deux champs « fichier » restent hors de la zone redessinée : l'appareil photo
    // met RSG en arrière-plan, et l'actualisation au retour ne doit pas perdre la photo.
    async picked(i) {
      const file = i.files?.[0]; i.value = ""; if (!file) return;
      if (!canEdit()) return;
      toast("Préparation de la photo…");
      try { const f = await prepare(file); this.openNew(f); }
      catch (err) { toast(err.message || "Impossible de lire ce fichier."); }
    },

    /* ----------------------------- fenêtre ----------------------------- */
    ensureDialog() {
      if ($("#cpDlg")) return;
      for (const [id, acc, capt] of [["cpCam", "image/*", true], ["cpFile", "image/*,application/pdf", false]]) {
        const i = document.createElement("input"); i.type = "file"; i.id = id; i.accept = acc; i.hidden = true;
        if (capt) i.setAttribute("capture", "environment");
        i.addEventListener("change", () => this.picked(i)); document.body.appendChild(i);
      }
      const d = document.createElement("dialog"); d.id = "cpDlg"; d.className = "cp-dlg";
      document.body.appendChild(d);
      d.addEventListener("click", e => this.dlgClick(e));
      d.addEventListener("input", e => { if (e.target.closest("[data-f]")) this.readForm(); });
      d.addEventListener("close", () => { this.edit = null; d.innerHTML = ""; });
    },
    openNew(f) {
      this.edit = { id: null, file: f, draft: { date: isoToday(), fournisseur: "", ttc: null, tvaTaux: 0.2, chantier: "" } };
      this.drawDialog();
    },
    async openExisting(id) {
      const d = store.get(COL, id); if (!d) return;
      this.edit = { id, file: null, draft: { ...d }, loading: true };
      this.drawDialog();
      try {
        const r = (await fetchRaw(PHOTO, [id])).get(id);
        if (this.edit?.id !== id) return;
        this.edit.file = r?.data ? { mime: d.photo?.mime || "image/jpeg", data: r.data } : null;
      } catch (e) { if (this.edit?.id === id) this.edit.err = "Photo indisponible hors connexion."; }
      if (this.edit?.id === id) { this.edit.loading = false; this.drawPreview(); }
    },
    suggestions() {
      const f = new Set(), c = new Set();
      for (const d of this.docs()) { if (tr(d.fournisseur)) f.add(tr(d.fournisseur)); if (tr(d.chantier)) c.add(tr(d.chantier)); }
      for (const p of store.list("pointage")) for (const h of Object.values(p.h || {})) if (tr(h?.c)) c.add(tr(h.c));
      for (const dv of store.list("devis")) if (tr(dv.client?.ref)) c.add(tr(dv.client.ref));
      const o = s => [...s].sort((a, b) => a.localeCompare(b, "fr")).map(v => `<option value="${esc(v)}">`).join("");
      return { f: o(f), c: o(c) };
    },
    drawDialog() {
      const dlg = $("#cpDlg"), e = this.edit, d = e.draft, s = this.suggestions(), isNew = !e.id;
      dlg.innerHTML = `<div class="dlg cp-form">
        <div class="cp-dhead"><h3>${isNew ? "Nouvelle pièce" : esc(d.fournisseur || "Facture / ticket")}</h3><button class="btn" data-x aria-label="Fermer">✕</button></div>
        <div class="cp-preview" id="cpPrev"></div>
        <div class="cp-fields">
          <label><span>Date</span><input type="date" data-f="date" value="${esc(d.date)}" required></label>
          <label><span>Fournisseur / magasin</span><input data-f="fournisseur" list="cpFour" value="${esc(d.fournisseur)}" placeholder="ex. Leroy Merlin, Total…" autocomplete="off"></label>
          <label><span>Montant TTC (€)</span><input data-f="ttc" inputmode="decimal" value="${inp(d.ttc)}" placeholder="0,00" autocomplete="off"></label>
          <label><span>Chantier</span><input data-f="chantier" list="cpCh" value="${esc(d.chantier)}" placeholder="ex. Dupont" autocomplete="off"></label>
          <div class="wide cp-tva"><span>TVA</span><div class="cp-tvaseg">${TVAS.map(t => `<button type="button" data-tva="${t}" class="${tvaOf(d) === t ? "on" : ""}">${pctTva(t)}</button>`).join("")}</div>
            <b id="cpHT"></b></div>
        </div>
        <p class="cp-name" id="cpName"></p>
        <datalist id="cpFour">${s.f}</datalist><datalist id="cpCh">${s.c}</datalist>
        <p class="cp-err" id="cpErr" role="alert"></p>
        <div class="cp-actions">
          ${isNew ? "" : `<button class="btn danger" data-del>Supprimer</button><button class="btn" data-dl>Télécharger</button>`}
          <span class="sp"></span>
          <button class="btn" data-x>${isNew ? "Annuler" : "Fermer"}</button>
          <button class="btn primary" data-save>${isNew ? "Enregistrer" : "Enregistrer les changements"}</button>
        </div>
      </div>`;
      this.drawPreview();
      if (!dlg.open) dlg.showModal();
      this.readForm();
    },
    drawPreview() {
      const box = $("#cpPrev"), e = this.edit; if (!box || !e) return;
      if (e.loading) { box.innerHTML = `<div class="cp-wait">Chargement de la photo…</div>`; return; }
      if (!e.file) { box.innerHTML = `<div class="cp-wait">${esc(e.err || "Pas de photo.")}</div>`; return; }
      if (e.file.mime === "application/pdf") { box.innerHTML = `<div class="cp-pdf"><b>PDF</b><span>${esc(e.file.name || "Document PDF")}</span><button class="btn" data-openpdf>Ouvrir le PDF</button></div>`; return; }
      box.innerHTML = `<img src="${e.file.data}" alt="Photo de la pièce" data-zoom title="Toucher pour agrandir">`;
    },
    readForm() {
      const e = this.edit; if (!e) return;
      $("#cpDlg").querySelectorAll("[data-f]").forEach(i => {
        const k = i.dataset.f; e.draft[k] = k === "ttc" ? num(i.value) : i.value;
      });
      const ht = htOf(e.draft), hb = $("#cpHT"); if (hb) hb.textContent = ht != null ? `soit ${money(ht)} HT` : "";
      const n = $("#cpName"); if (n) n.textContent = "Nom du fichier : " + fileName({ ...e.draft, date: e.draft.date || "date", photo: { mime: e.file?.mime } });
    },
    async dlgClick(ev) {
      const t = ev.target, dlg = $("#cpDlg"), e = this.edit; if (!e) return;
      if (t.closest("[data-x]")) return dlg.close();
      const tv = t.closest("[data-tva]");
      if (tv) { e.draft.tvaTaux = +tv.dataset.tva; dlg.querySelectorAll("[data-tva]").forEach(b => b.classList.toggle("on", b === tv)); return this.readForm(); }
      if (t.closest("[data-zoom]")) return $("#cpPrev").classList.toggle("zoom");
      if (t.closest("[data-openpdf]")) { const u = URL.createObjectURL(dataToBlob(e.file.data)); window.open(u, "_blank"); setTimeout(() => URL.revokeObjectURL(u), 60000); return; }
      if (t.closest("[data-dl]")) { if (!e.file) return toast("Photo pas encore chargée."); return saveFile(fileName({ ...e.draft, photo: { mime: e.file.mime } }), dataToBlob(e.file.data)); }
      const del = t.closest("[data-del]");
      if (del) {
        if (!del.classList.contains("armed")) { del.classList.add("armed"); del.textContent = "Confirmer la suppression"; return; }
        return this.remove(e.id);
      }
      if (t.closest("[data-save]")) return this.save(t.closest("[data-save]"));
    },
    async save(btn) {
      if (!canEdit()) return;
      this.readForm();
      const e = this.edit, d = e.draft, err = $("#cpErr");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date || "")) { err.textContent = "Indiquez la date de la facture ou du ticket."; return; }
      if (!tr(d.fournisseur)) { err.textContent = "Indiquez le fournisseur ou le magasin."; return; }
      if (d.ttc == null) { err.textContent = "Indiquez le montant (vous pourrez le corriger plus tard)."; return; }
      err.textContent = "";
      const fields = { date: d.date, fournisseur: tr(d.fournisseur), ttc: d.ttc, tvaTaux: tvaOf(d), chantier: tr(d.chantier) };
      btn.disabled = true; btn.textContent = "Enregistrement…";
      try {
        if (e.id) {
          await store.patch(COL, e.id, fields);
          toast("Modifications enregistrées");
        } else {
          const id = newId(), f = e.file;
          await insertRaw(PHOTO, id, { mime: f.mime, data: f.data });
          try {
            if (f.mini) { await insertRaw(MINI, id, { data: f.mini }); this.minis.set(id, f.mini); }
            await store.create(COL, { ...fields, photo: { mime: f.mime, w: f.w || null, h: f.h || null }, createdAt: new Date().toISOString() }, id);
          } catch (x) { try { await deleteRaw(PHOTO, id); await deleteRaw(MINI, id); } catch {} throw x; }
          toast(`Enregistré dans ${frMonth(d.date.slice(0, 7)).toLowerCase()}`);
        }
        this.ym = d.date.slice(0, 7); this.year = this.ym.slice(0, 4);
        $("#cpDlg").close(); this.render();
      } catch (x) {
        err.textContent = frError(x); btn.disabled = false; btn.textContent = e.id ? "Enregistrer les changements" : "Enregistrer";
      }
    },
    async remove(id) {
      if (!canEdit()) return;
      try {
        await store.remove(COL, id);
        try { await deleteRaw(PHOTO, id); await deleteRaw(MINI, id); } catch {}
        this.minis.delete(id); $("#cpDlg").close(); toast("Pièce supprimée"); this.render();
      } catch (x) { $("#cpErr").textContent = frError(x); }
    },

    /* ----------------------------- ZIP du mois ----------------------------- */
    async zipMonth() {
      const ym = this.ym, list = this.month(ym);
      if (!list.length) return;
      if (!window.JSZip) return toast("L'outil ZIP n'est pas chargé : ouvrez RSG une fois avec Internet.");
      const btn = this.el.querySelector("[data-zip]"); btn.disabled = true; btn.textContent = "Préparation…";
      try {
        const zip = new window.JSZip(), photos = await fetchRaw(PHOTO, list.map(d => d.id)), names = uniqueNames(list);
        let missing = 0;
        list.forEach((d, i) => { const r = photos.get(d.id); if (!r?.data) { missing++; return; } zip.file(names[i], dataToBlob(r.data)); });
        zip.file(`Récapitulatif ${frMonth(ym)}.csv`, csv(list, ym));
        const blob = await zip.generateAsync({ type: "blob" });
        await saveFile(`Comptabilité RSG - ${frMonth(ym)}.zip`, blob);
        toast(missing ? `ZIP créé (${missing} photo(s) introuvable(s)).` : "ZIP du mois enregistré dans Téléchargements");
      } catch (x) { toast(frError(x)); }
      finally { this.render(); }
    },

    /* ------------- Copie directe dans un dossier de l'ordinateur ------------- */
    // 1re fois : choisir le dossier (ex. Documents\Comptabilité RSG). Ensuite RSG le retient :
    // chaque mois va dans son sous-dossier « 2026-11 Novembre », photos et PDF nommés « date fournisseur montant ».
    async folder(change) {
      let h = change ? null : await idbGet("dir");
      if (h) {
        try {
          let s = await h.queryPermission({ mode: "readwrite" });
          if (s !== "granted") s = await h.requestPermission({ mode: "readwrite" });
          if (s === "granted") return h;
        } catch {}
      }
      h = await window.showDirectoryPicker({ id: "rsg-compta", mode: "readwrite", startIn: "documents" });
      await idbSet("dir", h); this.dirName = h.name;
      return h;
    },
    async copyMonth(change) {
      const ym = this.ym, list = this.month(ym), sub = `${ym} ${frMonthOnly(ym)}`;
      if (!list.length && !change) return;
      if (window.RSG_SAVE_FILE) {          // simulation
        return toast(`Simulation : sur ton PC, la 1re fois RSG te demande un dossier, puis y copie les ${list.length} factures dans « ${sub} ».`);
      }
      if (!canCopy()) return this.zipMonth();
      let root;
      try { root = await this.folder(change); }
      catch (x) { if (x?.name === "AbortError") return; toast("Ce dossier n'est pas accessible. Choisissez-en un autre (par exemple dans Documents)."); return; }
      if (!list.length) { this.render(); return toast(`Dossier choisi : ${root.name}`); }
      const btn = this.el.querySelector("[data-copy]"); if (btn) { btn.disabled = true; btn.textContent = "Copie en cours…"; }
      try {
        const dir = await root.getDirectoryHandle(sub, { create: true });
        const photos = await fetchRaw(PHOTO, list.map(d => d.id)), names = uniqueNames(list);
        let ok = 0, missing = 0;
        for (let i = 0; i < list.length; i++) {
          const r = photos.get(list[i].id); if (!r?.data) { missing++; continue; }
          if (btn) btn.textContent = `Copie ${i + 1} sur ${list.length}…`;
          const fh = await dir.getFileHandle(names[i], { create: true }), w = await fh.createWritable();
          await w.write(dataToBlob(r.data)); await w.close(); ok++;
        }
        toast(`${ok} facture${ok > 1 ? "s" : ""} copiée${ok > 1 ? "s" : ""} dans « ${root.name} › ${sub} »` + (missing ? ` (${missing} introuvable${missing > 1 ? "s" : ""})` : ""));
      } catch (x) { toast(frError(x)); }
      finally { this.render(); }
    },
  };

  tab.htOf = htOf;
  window.comptaTab = tab;
})();
