/* =====================================================================
   RSG — onglet « Pointage RSG »
   • PC (grand écran) : la feuille « Pointage journalier » (une ligne par heure,
     RSG + 3 personnes, chantier / travail effectué) à remplir comme dans Excel,
     et la feuille « Pointage mensuel » calculée toute seule.
   • Téléphone : un menu guidé — qui, quel chantier, quel travail, quelles heures.
   Données : collection « pointage », une fiche par personne et par jour
   (id = date_colonne, ex. 2026-10-28_1), avec les heures { "8": {c, t} }.
   ===================================================================== */
"use strict";
(function () {
  const COL = "pointage", NB = 4, HOURS = [...Array(24).keys()], SANS = "Sans chantier indiqué";
  const LOGO = () => window.RSG_LOGO_DEVIS || "logo-devis.png";
  const pad = n => String(n).padStart(2, "0");
  const hr = h => `${pad(h)}h – ${pad(h + 1)}h`;
  const isoToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
  const addMonths = (ym, n) => { let [y, m] = ym.split("-").map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${pad(m)}`; };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const frLong = iso => cap(new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
  const frShort = iso => cap(new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }));
  const frMonth = ym => cap(new Date(ym + "-15T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" }));
  const mobile = () => matchMedia("(max-width: 760px)").matches;
  const clone = o => JSON.parse(JSON.stringify(o));
  const tr = s => String(s ?? "").trim();
  const key = s => norm(tr(s));
  const filled = e => !!(e && (tr(e.c) || tr(e.t) || tr(e.cl)));
  /* ---------- client ↔ devis : relier une heure pointée à un devis ---------- */
  const devisOf = cl => !tr(cl) ? [] : store.list("devis").filter(d => d.statut !== "refuse" && key(d.client?.nom) === key(cl))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  // nom de chantier d'un devis : sa référence ; si le client a plusieurs devis avec la même référence, on ajoute le numéro
  const chLabel = d => {
    const ref = tr(d.client?.ref); if (!ref) return d.numero || "Devis";
    const twin = store.list("devis").some(x => x.id !== d.id && x.statut !== "refuse" && key(x.client?.nom) === key(d.client?.nom) && key(x.client?.ref) === key(ref));
    return twin ? `${ref} – ${d.numero}` : ref;
  };
  // pour reconnaître un devis : sa première ligne (jamais le prix : d'autres personnes peuvent pointer)
  const devisDesc = d => { const l = tr(String(d.lignes?.find(x => tr(x.d))?.d || "").split("\n")[0]); return l.length > 70 ? l.slice(0, 68) + "…" : l; };
  const shortNum = d => d?.numero || "";
  // client · chantier (+ n° du devis) : affiché dans le pointage mensuel et le récapitulatif d'une personne
  const chLab = (cl, c, id) => (tr(cl) ? tr(cl) + " · " : "") + chFull(c, id);
  // encadré « mois + année » (et le jour pour le pointage journalier), bien visible en haut à droite des PDF
  const perBox = (ym, iso) => { if (!ym) return ""; const dt = new Date((iso || ym + "-15") + "T12:00:00");
    return `<div class="pt-per">${iso ? `<i>${esc(cap(dt.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric" })))}</i>` : ""}<span>${esc(dt.toLocaleDateString("fr-FR", { month: "long" }))}</span><b>${dt.getFullYear()}</b></div>`; };
  // nom du chantier affiché et imprimé : toujours avec le numéro du devis relié (les pointages enregistrés ne changent pas)
  const chFull = (c, id) => { const n = tr(c) || SANS, dv = id && store.get("devis", id);
    return dv && dv.numero && !key(n).includes(key(dv.numero)) ? `${n} – ${dv.numero}` : n; };
  const matchDevis = (cl, c) => {
    if (!tr(c)) return null;
    const l = devisOf(cl), exact = l.find(d => key(chLabel(d)) === key(c) || key(d.numero) === key(c)); if (exact) return exact;
    const same = l.filter(d => key(d.client?.ref) === key(c)); return same.length === 1 ? same[0] : null;   // plusieurs devis : il faut choisir lequel
  };
  const devisTravaux = id => { const d = id && store.get("devis", id); if (!d) return [];
    const m = new Map(); for (const l of d.lignes || []) { const t = tr(String(l.d || "").split("\n")[0]); if (t && !m.has(key(t))) m.set(key(t), t); } return [...m.values()].slice(0, 12); };
  const linkOf = e => { const dv = matchDevis(e.cl, e.c); if (dv) e.d = dv.id; else delete e.d; return e; };
  const H = n => (n ? n + " h" : "–");
  const jours = n => n + " j";
  const joursL = n => n + (n > 1 ? " jours" : " jour");
  const initials = n => (tr(n).split(/\s+/).map(w => w[0]).join("").slice(0, 2) || "?").toUpperCase();
  const relDay = iso => { const t = isoToday(); return iso === t ? "Aujourd'hui" : iso === addDays(t, -1) ? "Hier" : iso === addDays(t, 1) ? "Demain" : ""; };

  const tab = {
    id: "pointage",
    title: "Pointage RSG",
    collection: COL,
    el: null, mode: null, view: "jour", date: isoToday(), month: isoToday().slice(0, 7), built: "",
    pending: new Map(), timers: new Map(), busy: new Set(), wz: null,

    /* ---------- données ---------- */
    doc(date, s) {
      const id = `${date}_${s}`;
      return this.pending.get(id) || store.get(COL, id) || { id, date, slot: s, nom: s ? "" : "RSG", h: {} };
    },
    day(date) { return [0, 1, 2, 3].map(s => this.doc(date, s)); },
    name(d) { return d.slot === 0 ? "RSG" : tr(d.nom); },
    label(d) { return this.name(d) || `Personne ${d.slot + 1}`; },
    all() {
      const m = new Map(store.list(COL).map(d => [d.id, d]));
      for (const [id, d] of this.pending) m.set(id, d);
      return [...m.values()];
    },
    hoursOf(d) { return Object.keys(d.h || {}).map(Number).filter(h => filled(d.h[h])).sort((a, b) => a - b); },

    detail(date) {
      const docs = this.day(date), rows = new Map(), per = [0, 0, 0, 0], sans = [0, 0, 0, 0];
      docs.forEach((d, s) => {
        for (const h of this.hoursOf(d)) {
          const e = d.h[h], c = tr(e.c); per[s]++;
          if (!c) { sans[s]++; continue; }
          if (!rows.has(key(c))) rows.set(key(c), { nom: c, v: [0, 0, 0, 0] });
          rows.get(key(c)).v[s]++;
        }
      });
      return { docs, rows: [...rows.values()], per, sans, total: per.reduce((a, b) => a + b, 0) };
    },

    monthStats(ym) {
      const pers = new Map(), ch = new Map(); let total = 0;
      const add = (m, nom, date, n) => {
        const k = key(nom); if (!m.has(k)) m.set(k, { nom, h: 0, j: new Set() });
        const x = m.get(k); x.h += n; x.j.add(date);
      };
      const docs = this.all().filter(d => String(d.date || "").startsWith(ym))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.slot - b.slot);
      for (const d of docs) {
        const hs = this.hoursOf(d); if (!hs.length) continue;
        add(pers, this.label(d), d.date, hs.length); total += hs.length;
        for (const h of hs) {
          const e = d.h[h]; add(ch, tr(e.c) || SANS, d.date, 1);
          const x = ch.get(key(tr(e.c) || SANS)); (x.cls ||= new Set()).add(tr(e.cl)); (x.ds ||= new Set()).add(e.d || "");
        }
      }
      // nom affiché : client · chantier – n° du devis (quand le chantier n'a qu'un client / un devis ce mois-ci)
      const lab = x => { if (!x.cls) return x.nom; const cl = x.cls.size === 1 ? [...x.cls][0] : "", d = x.ds.size === 1 ? [...x.ds][0] : ""; return chLab(cl, x.nom, d); };
      const out = m => [...m.values()].map(x => ({ nom: x.nom, lab: lab(x), h: x.h, j: x.j.size }));
      return { pers: out(pers), ch: out(ch), total, days: new Set(docs.filter(d => this.hoursOf(d).length).map(d => d.date)).size };
    },

    personStats(ym, nom) {
      const ch = new Map(), days = []; let total = 0;
      const docs = this.all().filter(d => String(d.date || "").startsWith(ym) && key(this.label(d)) === key(nom))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)));
      for (const d of docs) {
        const bl = this.blocks(d); if (!bl.length) continue;
        days.push({ date: d.date, blocks: bl });
        for (const b of bl) {
          const c = chLab(b.cl, b.c, b.d), k = key(c);
          if (!ch.has(k)) ch.set(k, { nom: c, h: 0, j: new Set() });
          const x = ch.get(k); x.h += b.hours.length; x.j.add(d.date); total += b.hours.length;
        }
      }
      return { ch: [...ch.values()].map(x => ({ nom: x.nom, h: x.h, j: x.j.size })), days, total, nbJours: days.length };
    },
    // Synthèse d'un chantier : sur un mois (ym) ou depuis le début (ym = null)
    chantierStats(ym, nom) {
      const pers = new Map(), byDay = new Map(); let total = 0;
      const docs = this.all().filter(d => !ym || String(d.date || "").startsWith(ym))
        .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.slot - b.slot);
      for (const d of docs) {
        for (const b of this.blocks(d)) {
          if (key(b.c || SANS) !== key(nom)) continue;
          const pn = this.label(d), k = key(pn), n = b.hours.length;
          if (!pers.has(k)) pers.set(k, { nom: pn, h: 0, j: new Set() });
          const x = pers.get(k); x.h += n; x.j.add(d.date); total += n;
          if (!byDay.has(d.date)) byDay.set(d.date, []);
          byDay.get(d.date).push({ pers: pn, from: b.from, to: b.to, t: b.t, h: n });
        }
      }
      const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, rows]) => ({ date, rows }));
      return { pers: [...pers.values()].map(x => ({ nom: x.nom, h: x.h, j: x.j.size })), days, total, nbJours: days.length,
        first: days[0]?.date, last: days.at(-1)?.date };
    },
    chantierSheet(ym, nom, extra = "") {
      const c = this.chantierStats(ym, nom), fr = iso => new Date(iso + "T12:00:00").toLocaleDateString("fr-FR");
      const per = ym ? frMonth(ym) : "Depuis le début du chantier";
      return `<div class="pt-sheet pt-msheet" ${extra}>
        <div class="pt-title"><img src="${LOGO()}" alt="RSG"><div><b>SYNTHÈSE CHANTIER</b><span>${esc(nom)} · ${per}</span></div>${perBox(ym)}</div>
        <h2>1. Heures par personne</h2>
        <table class="pt-sum"><thead><tr><th>Personne</th><th>Heures totales</th><th>Jours</th></tr></thead>
          <tbody>${c.pers.length ? c.pers.map(x => `<tr><td>${esc(x.nom)}</td><td class="b">${H(x.h)}</td><td>${jours(x.j)}</td></tr>`).join("")
            : `<tr><td colspan="3" class="empty">Aucune heure sur ce chantier pour cette période.</td></tr>`}</tbody></table>
        <h2>2. Détail par jour</h2>
        <table class="pt-sum pt-pday"><thead><tr><th>Date</th><th>Personne</th><th>Horaires</th><th>Travail effectué</th><th>Heures</th></tr></thead>
          <tbody>${c.days.length ? c.days.map(d => d.rows.map((r, i) => `<tr class="${i ? "cont" : ""}">
              <td>${i ? "" : esc(cap(new Date(d.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short", ...(ym ? {} : { year: "2-digit" }) })))}</td>
              <td>${esc(r.pers)}</td><td>${pad(r.from)}h – ${pad(r.to)}h</td><td>${esc(r.t)}</td><td class="b">${r.h} h</td></tr>`).join("")).join("")
            : `<tr><td colspan="5" class="empty">—</td></tr>`}</tbody></table>
        <h2>3. Total des heures sur le chantier</h2>
        <div class="pt-total"><span>Total ${esc(nom)}${c.first ? ` <small style="font-weight:400;opacity:.8">· du ${fr(c.first)} au ${fr(c.last)}</small>` : ""}</span><b>${c.total} h · ${jours(c.nbJours)}</b></div>
      </div>`;
    },
    personSheet(ym, nom, extra = "") {
      const p = this.personStats(ym, nom);
      return `<div class="pt-sheet pt-msheet" ${extra}>
        <div class="pt-title"><img src="${LOGO()}" alt="RSG"><div><b>RÉCAPITULATIF DES HEURES</b><span>${esc(nom)} · ${frMonth(ym)} · ${p.total} h · ${joursL(p.nbJours)}</span></div>${perBox(ym)}</div>
        <h2>1. Heures par chantier</h2>
        <table class="pt-sum"><thead><tr><th>Chantier</th><th>Heures totales</th><th>Jours</th></tr></thead>
          <tbody>${p.ch.length ? p.ch.map(x => `<tr><td>${esc(x.nom)}</td><td class="b">${H(x.h)}</td><td>${jours(x.j)}</td></tr>`).join("")
            : `<tr><td colspan="3" class="empty">Aucune heure pointée ce mois-ci.</td></tr>`}</tbody></table>
        <h2>2. Détail par jour</h2>
        <table class="pt-sum pt-pday"><thead><tr><th>Date</th><th>Horaires</th><th>Chantier</th><th>Travail effectué</th><th>Heures</th></tr></thead>
          <tbody>${p.days.length ? p.days.map(d => d.blocks.map((b, i) => `<tr class="${i ? "cont" : ""}">
              <td>${i ? "" : esc(cap(new Date(d.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })))}</td>
              <td>${pad(b.from)}h – ${pad(b.to)}h</td><td>${esc(chLab(b.cl, b.c, b.d))}</td><td>${esc(b.t)}</td><td class="b">${b.hours.length} h</td></tr>`).join("")).join("")
            : `<tr><td colspan="5" class="empty">—</td></tr>`}</tbody></table>
        <h2>3. Total des heures du mois</h2>
        <div class="pt-total"><span>Total des heures de ${esc(nom)}</span><b>${p.total} h · ${joursL(p.nbJours)}</b></div>
      </div>`;
    },

    // tous les chantiers, depuis le début
    allChantiers() {
      const m = new Map();
      for (const d of this.all()) for (const b of this.blocks(d)) {
        const c = b.c || SANS, k = key(c);
        if (!m.has(k)) m.set(k, { nom: c, h: 0, j: new Set(), p: new Set(), first: d.date, last: d.date });
        const x = m.get(k); x.h += b.hours.length; x.j.add(d.date); x.p.add(key(this.label(d)));
        if (d.date < x.first) x.first = d.date; if (d.date > x.last) x.last = d.date;
      }
      return [...m.values()].map(x => ({ nom: x.nom, h: x.h, j: x.j.size, p: x.p.size, first: x.first, last: x.last }))
        .sort((a, b) => b.last.localeCompare(a.last) || a.nom.localeCompare(b.nom, "fr"));
    },
    chantiersPc() {
      const fr = iso => new Date(iso + "T12:00:00").toLocaleDateString("fr-FR");
      if (this.chantier) return `
        <div class="pt-bar">
          <button class="btn" data-person-back>‹ Liste des chantiers</button>
          <button class="btn primary" data-mail="chantier">Envoyer en PDF par mail</button>
          <span class="pt-hint">Toutes les heures pointées sur ce chantier, depuis le début.</span>
        </div>
        <div class="pt-month pt-chone">${this.chantierSheet(null, this.chantier)}</div>`;
      const q = norm(this.chQ || ""), list = this.allChantiers().filter(x => !q || norm(x.nom).includes(q));
      return `
        <div class="pt-bar">
          <input id="ptChSearch" class="pt-chsearch" placeholder="Rechercher un chantier" value="${esc(this.chQ || "")}" aria-label="Rechercher un chantier">
          <span class="pt-hint">Cliquez sur un chantier pour voir les heures et les jours de chaque personne.</span>
        </div>
        <div class="pt-sheet pt-chlist">
          <div class="pt-title"><img src="${LOGO()}" alt="RSG"><div><b>CHANTIERS</b><span>Depuis le début</span></div></div>
          <table class="pt-sum"><thead><tr><th>Chantier</th><th>Heures totales</th><th>Jours</th><th>Personnes</th><th>Période</th></tr></thead>
          <tbody>${list.length ? list.map(x => `<tr class="click" data-chantier="${esc(x.nom)}"><td><span class="plink">${esc(x.nom)}</span><i class="go">Détail ›</i></td>
            <td class="b">${H(x.h)}</td><td>${jours(x.j)}</td><td>${x.p}</td><td class="per">${x.first === x.last ? fr(x.first) : `${fr(x.first)} → ${fr(x.last)}`}</td></tr>`).join("")
            : `<tr><td colspan="5" class="empty">${q ? "Aucun chantier ne correspond." : "Aucun chantier pointé pour l'instant."}</td></tr>`}</tbody></table>
        </div>`;
    },
    chantiersM() {
      if (this.chantier) return this.chantierM();
      const q = norm(this.chQ || ""), list = this.allChantiers().filter(x => !q || norm(x.nom).includes(q));
      return `
        <div class="field"><input id="ptChSearchM" placeholder="Rechercher un chantier" value="${esc(this.chQ || "")}" aria-label="Rechercher un chantier"></div>
        <div class="dv-card pt-mdet"><h3>Tous les chantiers</h3>${list.length
          ? list.map(x => `<button class="row click" data-chantier="${esc(x.nom)}"><span>${esc(x.nom)}</span><small>${jours(x.j)}</small><b>${x.h} h</b><i>›</i></button>`).join("")
          : `<p class="small">${q ? "Aucun chantier ne correspond." : "Aucun chantier pointé pour l'instant."}</p>`}</div>
        ${list.length ? `<p class="small pt-tip">Touchez un chantier pour voir les heures et les jours de chaque personne, depuis le début.</p>` : ""}`;
    },

    known() {
      const docs = this.all().sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const pe = new Map(), ch = new Map(), trv = new Map(), allT = new Map(), cls = new Map(), chCl = new Map();
      for (const d of docs) {
        const n = this.name(d);
        if (d.slot && n && !pe.has(key(n))) pe.set(key(n), n);
        for (const h of this.hoursOf(d)) {
          const c = tr(d.h[h].c), t = tr(d.h[h].t), cl = tr(d.h[h].cl);
          if (c && !ch.has(key(c))) ch.set(key(c), c);
          if (cl) { if (!cls.has(key(cl))) cls.set(key(cl), cl); if (c) { const m = chCl.get(key(cl)) || new Map(); if (!m.has(key(c))) m.set(key(c), c); chCl.set(key(cl), m); } }
          if (t) {
            if (!allT.has(key(t))) allT.set(key(t), t);
            const m = trv.get(key(c)) || new Map(); if (!m.has(key(t))) m.set(key(t), t); trv.set(key(c), m);
          }
        }
      }
      // clients : ceux déjà pointés (les plus récents d'abord), puis le répertoire des clients et les clients des devis
      const more = [...store.list("clients").map(c => tr(c.nom)), ...store.list("devis").map(d => tr(d.client?.nom))].filter(Boolean).sort((a, b) => a.localeCompare(b, "fr"));
      for (const n of more) if (!cls.has(key(n))) cls.set(key(n), n);
      return { pers: [...pe.values()], ch: [...ch.values()], trv: c => [...(trv.get(key(c))?.values() || [])], allT: [...allT.values()],
        cls: [...cls.values()], chOf: cl => [...(chCl.get(key(cl))?.values() || [])] };
    },

    /* ---------- enregistrement (une écriture regroupée par personne et par jour) ---------- */
    edit(date, s, fn, now) {
      if (!canEdit()) return false;
      const d = clone(this.doc(date, s)); d.h ||= {};
      fn(d);
      for (const h of Object.keys(d.h)) if (!filled(d.h[h])) delete d.h[h];
      this.pending.set(d.id, d); this.status();
      clearTimeout(this.timers.get(d.id));
      this.timers.set(d.id, setTimeout(() => this.write(d.id), now ? 0 : 600));
      return true;
    },
    async write(id) {
      this.timers.delete(id);
      if (this.busy.has(id)) { this.timers.set(id, setTimeout(() => this.write(id), 300)); return; }
      const d = this.pending.get(id); if (!d) return;
      this.busy.add(id);
      const body = { date: d.date, slot: d.slot, nom: d.nom || "", h: d.h };
      try {
        if (store.get(COL, id)) await store.patch(COL, id, body);
        else { try { await store.create(COL, body, id); } catch { await store.patch(COL, id, body); } }
        if (this.pending.get(id) === d) this.pending.delete(id);
      } catch (e) { toast(frError(e)); }
      finally { this.busy.delete(id); this.status(); if (!this.timers.size) this.render(); }
    },
    flushAll() { for (const [id, t] of [...this.timers]) { clearTimeout(t); this.write(id); } },
    status() {
      const st = this.el?.querySelector("#ptSt"); if (!st) return;
      const wait = this.pending.size > 0;
      st.classList.toggle("pending", wait);
      st.querySelector("span").textContent = wait ? "modif" : "save";
    },

    /* ---------- affichage ---------- */
    mount(el) {
      this.el = el; this.mode = mobile() ? "m" : "pc"; this.built = "";
      if (!this.mq) {
        this.mq = true;
        matchMedia("(max-width: 760px)").addEventListener("change", () => { if (current === this) this.mount(this.el); });
        window.addEventListener("pagehide", () => this.flushAll());
      }
      if (this.mode === "pc") this.mountPc(); else this.mountM();
    },
    render() {
      if (!this.el || current !== this) return;
      if ((mobile() ? "m" : "pc") !== this.mode) return this.mount(this.el);
      if (this.mode === "pc") this.renderPc(); else if (!this.wz) this.renderM();
    },

    /* ================= PC : feuilles comme dans Excel ================= */
    mountPc() {
      this.el.innerHTML = `<div class="pt pt-pc">
        <div class="pt-head">
          <h1>Pointage RSG</h1>
          <div class="pt-seg" role="tablist">
            <button data-v="jour">Pointage journalier</button>
            <button data-v="mois">Pointage mensuel</button>
            <button data-v="chantiers">Chantiers</button>
          </div>
          <span class="pt-st" id="ptSt"><i></i><span>save</span></span>
        </div>
        <div id="ptBody"></div>
        <datalist id="ptCl"></datalist><datalist id="ptCh"></datalist><datalist id="ptTr"></datalist><datalist id="ptPers"></datalist>
      </div>`;
      const el = this.el;
      el.querySelector(".pt-seg").onclick = e => {
        const b = e.target.closest("[data-v]"); if (!b) return;
        this.view = b.dataset.v; if (this.view === "mois") this.month = this.date.slice(0, 7);
        this.person = null; this.chantier = null; this.built = ""; this.renderPc();
      };
      if (!this.pcBound) this.bindPc(el);
      this.renderPc();
    },

    bindPc(el) {
      this.pcBound = true;
      el.addEventListener("click", e => {
        if (current !== this || this.mode !== "pc") return;
        const n = e.target.closest("[data-nav]");
        if (n) { if (this.view === "jour") this.date = addDays(this.date, +n.dataset.nav); else this.month = addMonths(this.month, +n.dataset.nav); return this.renderPc(); }
        const ml = e.target.closest("[data-mail]"); if (ml) return this.sendMail(ml.dataset.mail);
        const cr = e.target.closest("[data-cprsg]");
        if (cr) {
          const s = +cr.dataset.cprsg, inp = this.el.querySelector(`.pt-grid input[data-k="nom"][data-s="${s}"]`), nom = tr(inp?.value);
          if (!nom) { inp?.focus(); return toast("Écrivez d'abord le nom de la personne dans cette colonne."); }
          const busy = this.hoursOf(this.doc(this.date, s)).length;
          if (busy && !cr.classList.contains("armed")) { cr.classList.add("armed"); cr.textContent = "Confirmer ?"; setTimeout(() => { cr.classList.remove("armed"); cr.textContent = "⇩ Copier RSG"; }, 4000); return toast(`${nom} a déjà des heures : les mêmes horaires seront remplacés. Cliquez encore pour confirmer.`); }
          if (this.copyRSG(this.date, s, nom)) { this.fillGrid(true); this.fillDetail(); }
          return;
        }
        if (e.target.closest("[data-today]")) { this.date = isoToday(); this.month = this.date.slice(0, 7); return this.renderPc(); }
        const pr = e.target.closest("[data-person]"); if (pr) { this.person = pr.dataset.person; this.chantier = null; return this.renderPc(); }
        const chx = e.target.closest("[data-chantier]"); if (chx) { this.chantier = chx.dataset.chantier; this.chScope = this.view === "chantiers" ? "tout" : "mois"; this.person = null; window.scrollTo(0, 0); return this.renderPc(); }
        const sc = e.target.closest("[data-scope]"); if (sc) { this.chScope = sc.dataset.scope; return this.renderPc(); }
        if (e.target.closest("[data-person-back]")) { this.person = null; this.chantier = null; return this.renderPc(); }
        const dj = e.target.closest("[data-day]");
        if (dj) { this.date = dj.dataset.day; this.view = "jour"; return this.renderPc(); }
      });
      el.addEventListener("change", e => {
        if (current !== this) return;
        if (e.target.id === "ptDate" && e.target.value) { this.date = e.target.value; this.renderPc(); }
      });
      el.addEventListener("input", e => {
        if (current === this && e.target.id === "ptChSearch") { this.chQ = e.target.value; return this.renderPc(); }
        const i = e.target; if (current !== this || !i.matches(".pt-grid input")) return;
        const s = +i.dataset.s, v = i.value;
        const ok = this.edit(this.date, s, d => {
          if (i.dataset.k === "nom") d.nom = v;
          else { const h = +i.dataset.h; d.h[h] = linkOf({ ...(d.h[h] || {}), [i.dataset.k]: v }); }
        });
        if (!ok) { this.fillGrid(true); return; }
        if (i.dataset.h != null) {
          const e1 = this.doc(this.date, s).h[i.dataset.h];
          el.querySelectorAll(`.pt-grid input[data-s="${s}"][data-h="${i.dataset.h}"]`).forEach(x => x.closest("td").classList.toggle("on", filled(e1)));
          this.markLink(s, +i.dataset.h, e1);
        }
        this.fillDetail();
      });
      el.addEventListener("focusin", e => { if (current === this && e.target.matches(".pt-grid tbody input")) this.suggestFor(e.target); });
      el.addEventListener("change", e => {
        const i = e.target; if (current !== this || !i.matches('.pt-grid tbody input[data-k="cl"]')) return;
        const s = +i.dataset.s, h = +i.dataset.h, e0 = this.doc(this.date, s).h?.[h] || {}, dvs = devisOf(e0.cl);
        if (dvs.length === 1 && !tr(e0.c)) {                     // le client n'a qu'un devis : son chantier est proposé directement
          this.edit(this.date, s, d => { d.h[h] = linkOf({ ...(d.h[h] || {}), c: chLabel(dvs[0]) }); });
          this.fillGrid(); this.fillDetail(); toast(`Relié au devis ${dvs[0].numero} : ${devisDesc(dvs[0])}`);
        }
      });
      // Recopier une heure sur plusieurs heures : tirer le petit carré rouge (comme dans Excel)
      el.addEventListener("pointerdown", e => {
        const fh = e.target.closest(".pt-fh"); if (current !== this || !fh) return;
        e.preventDefault();                                            // la case garde le curseur
        const s = +fh.dataset.fill, h0 = +fh.dataset.fh, src = this.doc(this.date, s).h?.[h0];
        if (!filled(src) || !canEdit()) return;
        const cells = h => el.querySelectorAll(`.pt-grid input[data-s="${s}"][data-h="${h}"]`);
        let h1 = h0;
        const mark = on => { const [a, b] = h0 < h1 ? [h0, h1] : [h1, h0]; for (let h = a; h <= b; h++) cells(h).forEach(x => x.closest("td").classList.toggle("fill", on)); };
        const move = ev => {
          if (ev.clientY > innerHeight - 50) scrollBy(0, 14); else if (ev.clientY < 60) scrollBy(0, -14);
          const tr = document.elementFromPoint(ev.clientX, Math.min(innerHeight - 2, Math.max(2, ev.clientY)))?.closest(".pt-grid tbody tr");
          const inp = tr?.querySelector("input[data-h]"); if (!inp) return;
          mark(false); h1 = +inp.dataset.h; mark(true);
        };
        const up = () => {
          removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
          mark(false); document.body.classList.remove("pt-filling");
          if (h1 === h0) return;
          const [a, b] = h0 < h1 ? [h0, h1] : [h1, h0];
          const ok = this.edit(this.date, s, d => { for (let h = a; h <= b; h++) if (h !== h0) d.h[h] = { ...src }; });
          if (!ok) return;
          this.fillGrid(true); this.fillDetail();
          toast(`Recopié de ${pad(a)}h à ${pad(b + 1)}h${src.c ? " : " + src.c : ""}`);
        };
        document.body.classList.add("pt-filling"); mark(true);
        addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
      });
      el.addEventListener("keydown", e => {
        const i = e.target; if (current !== this || !i.matches(".pt-grid tbody input")) return;
        const go = dh => { const n = el.querySelector(`.pt-grid input[data-s="${i.dataset.s}"][data-k="${i.dataset.k}"][data-h="${+i.dataset.h + dh}"]`); if (n) { n.focus(); n.select(); } };
        if (e.key === "Enter") { e.preventDefault(); go(e.shiftKey ? -1 : 1); }
        else if ((e.ctrlKey || e.metaKey) && (e.key === "d" || e.key === "D")) {
          e.preventDefault();
          const up = el.querySelector(`.pt-grid input[data-s="${i.dataset.s}"][data-k="${i.dataset.k}"][data-h="${+i.dataset.h - 1}"]`);
          if (up) { i.value = up.value; i.dispatchEvent(new Event("input", { bubbles: true })); go(1); }
        }
      });
    },

    renderPc() {
      const body = this.el.querySelector("#ptBody"); if (!body) return;
      this.el.querySelectorAll(".pt-seg button").forEach(b => b.setAttribute("aria-selected", b.dataset.v === this.view));
      const k = this.known();
      const opts = a => a.slice(0, 60).map(v => `<option value="${esc(v)}"></option>`).join("");
      this.el.querySelector("#ptCh").innerHTML = opts(k.ch);
      this.el.querySelector("#ptCl").innerHTML = opts(k.cls);
      this.el.querySelector("#ptTr").innerHTML = opts(k.allT);
      this.el.querySelector("#ptPers").innerHTML = opts(k.pers);
      const act = document.activeElement; if (act && this.el.contains(act) && act.matches(".pt-grid tbody input")) this.suggestFor(act);
      this.status();

      if (this.view === "mois") { this.built = ""; body.innerHTML = this.monthPc(); return; }
      if (this.view === "chantiers") {
        this.built = ""; const f = document.activeElement?.id === "ptChSearch", pos = f ? document.activeElement.selectionStart : 0;
        body.innerHTML = this.chantiersPc();
        if (f) { const i = $("#ptChSearch"); i && (i.focus(), i.setSelectionRange(pos, pos)); }
        return;
      }
      const sig = "jour|" + this.date;
      if (this.built !== sig) {
        this.built = sig;
        const rel = relDay(this.date);
        body.innerHTML = `
          <div class="pt-bar">
            <button class="btn" data-nav="-1" aria-label="Jour précédent">‹</button>
            <input type="date" id="ptDate" value="${this.date}" aria-label="Date du pointage">
            <button class="btn" data-nav="1" aria-label="Jour suivant">›</button>
            <button class="btn" data-today ${rel === "Aujourd'hui" ? "disabled" : ""}>Aujourd'hui</button>
            <button class="btn primary" data-mail="jour">Envoyer en PDF par mail</button>
            <span class="pt-hint">Cases jaunes à remplir · tirez le petit carré rouge <b class="pt-fhk"></b> d'une heure remplie pour la recopier sur plusieurs heures · <kbd>Entrée</kbd> case du dessous · <kbd>Ctrl</kbd>+<kbd>D</kbd> recopier la case du dessus</span>
          </div>
          <div class="pt-sheet">
            <div class="pt-title">
              <img src="${LOGO()}" alt="RSG">
              <div><b>POINTAGE JOURNALIER</b><span>${frLong(this.date)}${rel ? ` · ${rel}` : ""}</span></div>
            </div>
            <table class="pt-grid">
              <colgroup><col class="hcol">${"<col class=\"kc\"><col class=\"cc\"><col class=\"tc\">".repeat(NB)}</colgroup>
              <thead>
                <tr><th rowspan="2" class="hcell">Heure</th>
                  <th colspan="3" class="p0">RSG</th>
                  ${[1, 2, 3].map(s => `<th colspan="3" class="pn"><div class="pt-pnw"><input data-s="${s}" data-k="nom" list="ptPers" placeholder="Nom de la personne ${s + 1}" aria-label="Nom de la personne ${s + 1}" autocomplete="off"><button class="pt-cp" data-cprsg="${s}" title="Recopier toutes les heures de RSG de ce jour sur cette personne (travail d'équipe)">⇩ Copier RSG</button></div></th>`).join("")}
                </tr>
                <tr>${"<th class=\"kh\">Client</th><th>Chantier</th><th>Travail effectué</th>".repeat(NB)}</tr>
              </thead>
              <tbody>${HOURS.map(h => `<tr class="${h < 6 || h > 20 ? "night" : ""}"><th>${hr(h)}</th>${[0, 1, 2, 3].map(s =>
                `<td class="k"><input data-s="${s}" data-h="${h}" data-k="cl" list="ptCl" autocomplete="off" aria-label="Client ${hr(h)}"></td><td class="c"><input data-s="${s}" data-h="${h}" data-k="c" list="ptCh" autocomplete="off" aria-label="Chantier ${hr(h)}"></td><td class="t"><input data-s="${s}" data-h="${h}" data-k="t" list="ptTr" autocomplete="off" aria-label="Travail ${hr(h)}"><span class="pt-fh" data-fill="${s}" data-fh="${h}" title="Tirer vers le bas (ou le haut) pour recopier sur plusieurs heures"></span></td>`).join("")}</tr>`).join("")}
              </tbody>
            </table>
            <table class="pt-det" id="ptDet"></table>
          </div>`;
      }
      this.fillGrid(); this.fillDetail();
    },

    fillGrid(force) {
      const docs = this.day(this.date), act = document.activeElement;
      this.el.querySelectorAll(".pt-grid input").forEach(i => {
        const d = docs[+i.dataset.s];
        const v = i.dataset.k === "nom" ? (d.nom || "") : (d.h?.[i.dataset.h]?.[i.dataset.k] || "");
        if ((i !== act || force) && i.value !== v) i.value = v;
        if (i.dataset.k !== "nom") i.closest("td").classList.toggle("on", filled(d.h?.[i.dataset.h]));
        if (i.dataset.k === "c") this.markLink(+i.dataset.s, +i.dataset.h, d.h?.[i.dataset.h]);
      });
    },
    // pastille verte sur la case chantier quand l'heure est reliée à un devis
    markLink(s, h, e) {
      const i = this.el.querySelector(`.pt-grid input[data-s="${s}"][data-h="${h}"][data-k="c"]`); if (!i) return;
      const dv = e?.d && store.get("devis", e.d), td = i.closest("td");
      td.classList.toggle("lk", !!dv); td.title = dv ? `Relié au devis ${dv.numero} : ${devisDesc(dv)}` : "";
      const tw = e?.cl && e?.c && !dv && devisOf(e.cl).filter(d => key(d.client?.ref) === key(e.c)).length > 1;
      td.classList.toggle("amb", !!tw); if (tw) td.title = "Plusieurs devis de ce client ont ce chantier : choisissez celui avec le bon numéro dans la liste";
    },
    // listes proposées selon la ligne : chantiers des devis du client, travaux du devis
    suggestFor(i) {
      const k = this.known(), s = i.dataset.s, h = i.dataset.h, e = this.doc(this.date, +s).h?.[h] || {};
      const opts = a => [...new Map(a.filter(Boolean).map(v => [key(v), v])).values()].slice(0, 60).map(v => `<option value="${esc(v)}"></option>`).join("");
      if (i.dataset.k === "c") {
        const dvs = devisOf(e.cl), seen = new Set(dvs.map(d => key(chLabel(d))));
        this.el.querySelector("#ptCh").innerHTML = dvs.map(d => `<option value="${esc(chLabel(d))}" label="Devis ${esc(d.numero)} · ${esc(devisDesc(d))}"></option>`).join("")
          + opts([...k.chOf(e.cl), ...k.ch].filter(v => !seen.has(key(v))));
      }
      if (i.dataset.k === "t") this.el.querySelector("#ptTr").innerHTML = opts([...devisTravaux(e.d), ...k.trv(e.c), ...k.allT]);
    },
    fillDetail() {
      const t = this.el.querySelector("#ptDet"); if (!t) return;
      t.innerHTML = this.detailInner(this.date);
    },
    detailInner(date) {
      const { docs, rows, per, sans, total } = this.detail(date);
      const tdv = (v, s) => `<td class="${s === 0 ? "r" : ""}">${H(v)}</td>`;
      return `<thead><tr><th>Détail des heures par chantier</th>${docs.map((d, s) => `<th class="${s ? "" : "p0"}">${esc(this.label(d))}</th>`).join("")}<th>Total chantier</th></tr></thead>
        <tbody>${rows.length ? rows.map(r => `<tr><td>${esc(r.nom)}</td>${r.v.map(tdv).join("")}<td class="tot">${H(r.v.reduce((a, b) => a + b, 0))}</td></tr>`).join("")
          : `<tr><td colspan="6" class="empty">Les chantiers s'ajoutent ici dès qu'une heure est remplie.</td></tr>`}
          <tr class="sans"><td>${SANS}</td>${sans.map(v => `<td>${H(v)}</td>`).join("")}<td>${H(sans.reduce((a, b) => a + b, 0))}</td></tr>
        </tbody>
        <tfoot><tr><td>Heures totales</td>${per.map((v, s) => `<td class="${s ? "" : "p0"}">${H(v)}</td>`).join("")}<td class="big">${H(total)}</td></tr></tfoot>`;
    },

    monthSheet(ym, extra = "", click = false) {
      const m = this.monthStats(ym);
      const table = (titre, col, list, vide, pers) => `<h2>${titre}</h2>
        <table class="pt-sum"><thead><tr><th>${col}</th><th>Heures totales</th><th>Jours</th></tr></thead>
        <tbody>${list.length ? list.map(x => click
          ? `<tr class="click" ${pers ? "data-person" : "data-chantier"}="${esc(x.nom)}" title="Voir le détail de ${esc(x.nom)}"><td><span class="plink">${esc(x.lab || x.nom)}</span><i class="go">Détail ›</i></td><td class="b">${H(x.h)}</td><td>${jours(x.j)}</td></tr>`
          : `<tr><td>${esc(x.lab || x.nom)}</td><td class="b">${H(x.h)}</td><td>${jours(x.j)}</td></tr>`).join("")
          : `<tr><td colspan="3" class="empty">${vide}</td></tr>`}</tbody></table>`;
      return `<div class="pt-sheet pt-msheet" ${extra}>
            <div class="pt-title"><img src="${LOGO()}" alt="RSG"><div><b>POINTAGE MENSUEL</b><span>${frMonth(ym)}</span></div>${perBox(ym)}</div>
            ${table("1. Heures totales par personne", "Personne", m.pers, "Aucune heure pointée ce mois-ci.", true)}
            ${click && m.pers.length ? `<p class="pt-note noprint">Cliquez sur le nom d'une personne pour voir ses heures sur chaque chantier.</p>` : ""}
            ${table("2. Heures totales réalisées par chantier", "Chantier", m.ch, "Aucun chantier ce mois-ci.")}
            ${click && m.ch.length ? `<p class="pt-note noprint">Cliquez sur un chantier pour voir qui y a travaillé et combien de temps.</p>` : ""}
            <h2>3. Total des heures du mois</h2>
            <div class="pt-total"><span>Total des heures du mois</span><b>${m.total} h</b></div>
            <p class="pt-note">Un même chantier ou une même personne doit toujours être écrit de la même façon pour être additionné sur la même ligne.</p>
          </div>`;
    },
    dayHtml(date) {
      const docs = this.day(date);
      return `<div class="pt pt-pdf"><div class="pt-sheet" style="width:1120px">
        <div class="pt-title"><img src="${LOGO()}" alt="RSG"><div><b>POINTAGE JOURNALIER</b><span>${frLong(date)}</span></div>${perBox(date.slice(0, 7), date)}</div>
        <table class="pt-grid">
          <colgroup><col class="hcol">${"<col class=\"kc\"><col class=\"cc\"><col class=\"tc\">".repeat(NB)}</colgroup>
          <thead><tr><th rowspan="2" class="hcell">Heure</th><th colspan="3" class="p0">RSG</th>
            ${[1, 2, 3].map(s => `<th colspan="3" class="pn">${esc(this.name(docs[s]) || "")}</th>`).join("")}</tr>
            <tr>${"<th class=\"kh\">Client</th><th>Chantier</th><th>Travail effectué</th>".repeat(NB)}</tr></thead>
          <tbody>${HOURS.map(h => `<tr class="${h < 6 || h > 20 ? "night" : ""}"><th>${hr(h)}</th>${docs.map(d => { const e = d.h?.[h], on = filled(e) ? " on" : "";
            return `<td class="k${on}">${esc(tr(e?.cl))}</td><td class="c${on}">${esc(tr(e?.c) ? chFull(e.c, e.d) : "")}</td><td class="t${on}">${esc(tr(e?.t))}</td>`; }).join("")}</tr>`).join("")}</tbody>
        </table>
        <table class="pt-det">${this.detailInner(date)}</table>
        <div class="pt-sign">Signature :</div>
      </div></div>`;
    },
    // Sauvegarde PDF (Réglages) : pour chaque mois de la période, le mensuel, le récapitulatif
    // de chaque personne et chaque journée pointée.
    exportPdf(p) {
      const k = window.devisKit, jobs = [];
      const docs = this.all().filter(d => this.hoursOf(d).length && (!p || (d.date >= p.from && d.date <= p.to)));
      const months = [...new Set(docs.map(d => d.date.slice(0, 7)))].sort();
      for (const ym of months) {
        const dir = `Pointage/${ym}/`, wrap = h => `<div class="pt pt-pdf">${h}</div>`;
        jobs.push({ path: dir + `Pointage mensuel RSG - ${ym}.pdf`, make: () => k.makePDF({}, { html: wrap(this.monthSheet(ym, 'style="width:794px"')) }) });
        for (const x of this.monthStats(ym).pers) {
          const slug = String(x.nom).replace(/[\\/:*?"<>|]+/g, "-");
          jobs.push({ path: dir + `Personnes/Récapitulatif ${slug} - ${ym}.pdf`, make: () => k.makePDF({}, { html: wrap(this.personSheet(ym, x.nom, 'style="width:794px"')) }) });
        }
        for (const x of this.monthStats(ym).ch) {
          const slug = String(x.nom).replace(/[\\/:*?"<>|]+/g, "-");
          jobs.push({ path: dir + `Chantiers/Synthèse ${slug} - ${ym}.pdf`, make: () => k.makePDF({}, { html: wrap(this.chantierSheet(ym, x.nom, 'style="width:794px"')) }) });
        }
        for (const date of [...new Set(docs.filter(d => d.date.startsWith(ym)).map(d => d.date))].sort())
          jobs.push({ path: dir + `Jours/Pointage journalier RSG - ${date}.pdf`, make: () => k.makePDF({}, { html: this.dayHtml(date), landscape: true }) });
      }
      if (!p) {                                   // période « Tout » : aussi la synthèse de chaque chantier depuis le début
        const chs = new Map(); docs.forEach(d => this.blocks(d).forEach(b => { const c = b.c || SANS; if (!chs.has(key(c))) chs.set(key(c), c); }));
        for (const c of chs.values()) {
          const slug = String(c).replace(/[\\/:*?"<>|]+/g, "-");
          jobs.push({ path: `Pointage/Chantiers depuis le début/Synthèse ${slug}.pdf`, make: () => k.makePDF({}, { html: `<div class="pt pt-pdf">${this.chantierSheet(null, c, 'style="width:794px"')}</div>` }) });
        }
      }
      return jobs;
    },
    sendMail(kind) {
      const k = window.devisKit; if (!k) return;
      this.flushAll();
      const ME = k.ENT.mail, list = a => a.length ? a.map(x => `- ${x.nom} : ${x.h} h`).join("\n") : "- aucune";
      let o;
      if (kind === "jour") {
        const { docs, rows, per, sans, total } = this.detail(this.date);
        const pers = docs.map((d, s) => ({ nom: this.label(d), h: per[s] })).filter(x => x.h);
        const ch = rows.map(r => ({ nom: r.nom, h: r.v.reduce((a, b) => a + b, 0) }));
        const ns = sans.reduce((a, b) => a + b, 0); if (ns) ch.push({ nom: SANS, h: ns });
        o = { html: this.dayHtml(this.date), landscape: true, title: `Pointage journalier ${this.date}`, name: `Pointage journalier RSG - ${this.date}.pdf`,
          what: "du pointage journalier",
          texts: { to: ME, subject: `Pointage journalier RSG – ${frLong(this.date)}`,
            body: `Bonjour,\n\nCi-joint le pointage journalier du ${frLong(this.date).toLowerCase()}.\n\nHeures par personne :\n${list(pers)}\n\nHeures par chantier :\n${list(ch)}\n\nTotal de la journée : ${total} h\n\nRSG – Réalisations Soudures Générales` } };
      } else if (kind === "chantier" && this.chantier) {
        const nom = this.chantier, ym = this.chScope === "tout" ? null : this.month, c = this.chantierStats(ym, nom);
        const slug = String(nom).replace(/[\\/:*?"<>|]+/g, "-"), per = ym ? frMonth(ym) : "depuis le début";
        o = { html: `<div class="pt pt-pdf">${this.chantierSheet(ym, nom, 'style="width:794px"')}</div>`, title: `Chantier ${nom}`,
          name: `Synthèse chantier ${slug} RSG - ${ym || "depuis le début"}.pdf`, what: `de la synthèse du chantier ${nom}`,
          texts: { to: ME, subject: `Synthèse du chantier ${nom} – ${per} – RSG`,
            body: `Bonjour,\n\nCi-joint la synthèse des heures du chantier ${nom} (${per.toLowerCase()}).\n\nHeures par personne :\n${list(c.pers)}\n\nTotal sur le chantier : ${c.total} h sur ${c.nbJours} jour${c.nbJours > 1 ? "s" : ""}.\n\nRSG – Réalisations Soudures Générales` } };
      } else if (kind === "personne" && this.person) {
        const nom = this.person, p = this.personStats(this.month, nom), slug = String(nom).replace(/[\\/:*?"<>|]+/g, "-");
        o = { html: `<div class="pt pt-pdf">${this.personSheet(this.month, nom, 'style="width:794px"')}</div>`, title: `Heures de ${nom} ${this.month}`,
          name: `Pointage ${slug} RSG - ${this.month}.pdf`, what: `du récapitulatif de ${nom}`,
          texts: { to: ME, subject: `Pointage de ${nom} – ${frMonth(this.month)} – RSG`,
            body: `Bonjour,\n\nCi-joint le récapitulatif des heures de ${nom} : ${frMonth(this.month).toLowerCase()}.\n\nHeures par chantier :\n${list(p.ch)}\n\nTotal : ${p.total} h sur ${p.nbJours} jour${p.nbJours > 1 ? "s" : ""}.\n\nRSG – Réalisations Soudures Générales` } };
      } else {
        const m = this.monthStats(this.month);
        o = { html: `<div class="pt pt-pdf">${this.monthSheet(this.month, 'style="width:794px"')}</div>`, title: `Pointage mensuel ${this.month}`, name: `Pointage mensuel RSG - ${this.month}.pdf`,
          what: "du pointage mensuel",
          texts: { to: ME, subject: `Pointage mensuel RSG – ${frMonth(this.month)}`,
            body: `Bonjour,\n\nCi-joint le pointage mensuel : ${frMonth(this.month).toLowerCase()}.\n\n1. Heures totales par personne :\n${list(m.pers)}\n\n2. Heures totales réalisées par chantier :\n${list(m.ch)}\n\n3. Total des heures du mois : ${m.total} h\n\nRSG – Réalisations Soudures Générales` } };
      }
      return this.pdfMail(o);
    },
    // Crée le PDF récapitulatif et l'envoie : le message ne contient qu'une ligne, tout est dans le PDF.
    // Téléphone : le PDF est partagé directement (Gmail l'a déjà en pièce jointe).
    // PC : le PDF est enregistré dans Téléchargements et Gmail s'ouvre, il reste à glisser le PDF.
    async pdfMail(o) {
      const k = window.devisKit, ME = k.ENT.mail;
      if (this.pdfBusy) return; this.pdfBusy = true;
      const subject = o.texts.subject, body = `Bonjour,\n\nCi-joint le PDF ${o.what}.\n\nRSG – Réalisations Soudures Générales`;
      toast("Création du PDF…");
      try {
        const blob = await k.makePDF({}, o);
        if (window.RSG_SIM_MAIL) { await window.RSG_SIM_MAIL({ from: ME, to: ME, bcc: "", subject, body, file: o.name, blob }); return; }
        const file = new File([blob], o.name, { type: "application/pdf" });
        if (k.mobile() && navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: subject, text: body }); return; }
          catch (e) { if (e?.name === "AbortError") return; }          // partage annulé : rien d'autre à faire
        }
        const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = o.name;
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
        if (k.mobile()) location.href = "mailto:" + encodeURIComponent(ME) + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
        else window.open("https://mail.google.com/mail/?view=cm&fs=1&authuser=" + encodeURIComponent(ME) + "&to=" + encodeURIComponent(ME) +
          "&su=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body), "_blank", "noopener");
        toast("PDF enregistré dans Téléchargements : glissez-le dans le mail");
      } catch (e) { toast(e?.message || String(e)); }
      finally { this.pdfBusy = false; }
    },

    monthPc() {
      const m = this.monthStats(this.month), cur = this.month === isoToday().slice(0, 7);
      const daysInMonth = new Date(+this.month.slice(0, 4), +this.month.slice(5, 7), 0).getDate();
      const dayList = [...Array(daysInMonth).keys()].map(i => `${this.month}-${pad(i + 1)}`);
      const perDay = dayList.map(d => [d, this.detail(d).total]);
      return `
        <div class="pt-bar">
          <button class="btn" data-nav="-1" aria-label="Mois précédent">‹</button>
          <b class="pt-mlabel">${frMonth(this.month)}</b>
          <button class="btn" data-nav="1" aria-label="Mois suivant">›</button>
          <button class="btn" data-today ${cur ? "disabled" : ""}>Mois en cours</button>
          ${this.chantier ? `<button class="btn" data-person-back>‹ Retour au récapitulatif du mois</button>
          <span class="pt-scope"><button data-scope="mois" class="${this.chScope !== "tout" ? "on" : ""}">Ce mois-ci</button><button data-scope="tout" class="${this.chScope === "tout" ? "on" : ""}">Depuis le début</button></span>
          <button class="btn primary" data-mail="chantier">Envoyer en PDF par mail</button>`
          : this.person ? `<button class="btn" data-person-back>‹ Retour au récapitulatif du mois</button>
          <button class="btn primary" data-mail="personne">Envoyer en PDF par mail</button>` : `<button class="btn primary" data-mail="mois">Envoyer en PDF par mail</button>`}
          <span class="pt-hint">Calculé tout seul à partir des pointages journaliers : rien à remplir ici.</span>
        </div>
        <div class="pt-month">
          ${this.chantier ? this.chantierSheet(this.chScope === "tout" ? null : this.month, this.chantier)
            : this.person ? this.personSheet(this.month, this.person) : this.monthSheet(this.month, "", true)}
          <aside class="pt-days">
            <h3>Jours du mois</h3>
            <div>${perDay.map(([d, n]) => { const wd = new Date(d + "T12:00:00").getDay();
              return `<button data-day="${d}" class="${n ? "has" : ""}${wd === 0 || wd === 6 ? " we" : ""}"><span>${cap(new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" }))}</span><b>${n ? n + " h" : ""}</b></button>`; }).join("")}</div>
          </aside>
        </div>`;
    },

    /* ================= Téléphone : menu guidé ================= */
    mountM() {
      if (this.wz) return this.renderWz();
      this.el.innerHTML = `<div class="dv-m pt-m">
        <h1>Pointage RSG</h1>
        <div class="dv-seg pt-mseg pt-mseg3"><button data-v="jour">Journée</button><button data-v="mois">Mois</button><button data-v="chantiers">Chantiers</button></div>
        <div id="ptBody"></div>
      </div>`;
      if (!this.mBound) {
        this.mBound = true;
        this.el.addEventListener("click", e => this.clickM(e));
        this.el.addEventListener("change", e => this.changeM(e));
        this.el.addEventListener("input", e => this.inputM(e));
      }
      this.renderM();
    },
    renderM() {
      const body = this.el.querySelector("#ptBody"); if (!body) return;
      this.el.querySelectorAll(".pt-mseg button[data-v]").forEach(b => b.classList.toggle("on", b.dataset.v === this.view));
      body.innerHTML = this.view === "mois" ? this.monthM() : this.view === "chantiers" ? this.chantiersM() : this.dayM();
    },
    blocks(d) {
      const out = []; let cur = null;
      for (const h of this.hoursOf(d)) {
        const e = d.h[h], sig = key(e.cl) + "|" + key(e.c) + "|" + key(e.t);
        if (cur && cur.sig === sig && cur.to === h) { cur.to = h + 1; cur.hours.push(h); }
        else { cur = { sig, from: h, to: h + 1, cl: tr(e.cl), c: tr(e.c), t: tr(e.t), d: e.d || null, hours: [h] }; out.push(cur); }
      }
      return out;
    },
    dayM() {
      const { docs, rows, per, sans, total } = this.detail(this.date), rel = relDay(this.date);
      const cards = docs.map((d, s) => {
        const bl = this.blocks(d); if (!bl.length) return "";
        return `<div class="dv-card pt-pers">
          <div class="pt-ph"><span class="av${s ? "" : " rsg"}">${s ? esc(initials(this.label(d))) : "RSG"}</span><b>${esc(this.label(d))}</b><em>${per[s]} h</em></div>
          ${bl.map(b => `<div class="pt-blkrow"><button class="pt-blk" data-blk="${s}|${b.hours.join(",")}">
            <span class="hrs">${pad(b.from)}h – ${pad(b.to)}h</span>
            <span class="what">${b.cl ? `<em class="pt-cl">${esc(b.cl)}${b.d && store.get("devis", b.d) ? ` <i class="pt-lk">devis</i>` : ""}</em>` : ""}<b>${esc(chFull(b.c, b.d))}</b>${b.t ? `<small>${esc(b.t)}</small>` : ""}</span>
            <i>${b.hours.length} h</i></button>
            <button class="pt-trash" data-del="${s}|${b.hours.join(",")}" aria-label="Supprimer ce pointage"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg><span>Supprimer ?</span></button></div>`).join("")}
        ${s === 0 ? this.copyBoxM(docs) : ""}
        </div>`;
      }).join("");
      return `
        <div class="pt-mdate">
          <button data-mnav="-1" aria-label="Jour précédent">‹</button>
          <label><b>${frShort(this.date)}</b><span>${rel || new Date(this.date + "T12:00:00").getFullYear()}</span>
            <input type="date" id="ptMDate" value="${this.date}" aria-label="Choisir la date"></label>
          <button data-mnav="1" aria-label="Jour suivant">›</button>
        </div>
        <button class="btn primary big" data-new>+ Pointer des heures</button>
        ${cards || `<div class="dv-card pt-empty">Aucune heure pointée ${rel === "Aujourd'hui" ? "aujourd'hui" : "ce jour-là"}.<br>Touchez « + Pointer des heures » pour commencer.</div>`}
        ${total ? `<div class="dv-card pt-mdet"><h3>Détail des heures par chantier</h3>
          ${rows.map(r => `<div class="row"><span>${esc(r.nom)}</span><b>${H(r.v.reduce((a, b) => a + b, 0))}</b></div>`).join("")}
          ${sans.some(Boolean) ? `<div class="row sans"><span>${SANS}</span><b>${H(sans.reduce((a, b) => a + b, 0))}</b></div>` : ""}
          <div class="row tot"><span>Heures totales du jour</span><b>${total} h</b></div></div>
          <button class="btn big" data-mail="jour">Envoyer le pointage du jour en PDF</button>` : ""}`;
    },
    personM() {
      const nom = this.person, p = this.personStats(this.month, nom);
      return `
        <button class="btn pt-back" data-person-back>‹ Récapitulatif du mois</button>
        <div class="pt-mdate">
          <button data-mnav="-1" aria-label="Mois précédent">‹</button>
          <label><b>${esc(nom)}</b><span>${frMonth(this.month)} · ${p.total} h · ${joursL(p.nbJours)}</span></label>
          <button data-mnav="1" aria-label="Mois suivant">›</button>
        </div>
        <div class="dv-card pt-mdet"><h3>Heures par chantier</h3>${p.ch.length
          ? p.ch.map(x => `<div class="row"><span>${esc(x.nom)}</span><small>${jours(x.j)}</small><b>${x.h} h</b></div>`).join("")
          : `<p class="small">Aucune heure pointée ce mois-ci.</p>`}
          <div class="row tot"><span>Total de ${esc(nom)}</span><small>${joursL(p.nbJours)}</small><b>${p.total} h</b></div></div>
        ${p.days.length ? `<div class="dv-card pt-mdet pt-mdays"><h3>Détail par jour</h3>${p.days.map(d => `<div class="pday">
          <b>${esc(frShort(d.date))}</b>${d.blocks.map(b => `<div class="row"><span><em>${pad(b.from)}h – ${pad(b.to)}h</em> ${esc(chLab(b.cl, b.c, b.d))}${b.t ? `<small> · ${esc(b.t)}</small>` : ""}</span><b>${b.hours.length} h</b></div>`).join("")}</div>`).join("")}</div>` : ""}
        <button class="btn big" data-mail="personne">Envoyer le récapitulatif de ${esc(nom)} en PDF</button>`;
    },
    chantierM() {
      const liste = this.view === "chantiers";
      const nom = this.chantier, tout = liste || this.chScope === "tout", c = this.chantierStats(tout ? null : this.month, nom);
      return `
        <button class="btn pt-back" data-person-back>‹ ${liste ? "Liste des chantiers" : "Récapitulatif du mois"}</button>
        <div class="pt-mdate">
          ${tout ? "<span></span>" : `<button data-mnav="-1" aria-label="Mois précédent">‹</button>`}
          <label><b>${esc(nom)}</b><span>${tout ? "Depuis le début" : frMonth(this.month)}</span></label>
          ${tout ? "<span></span>" : `<button data-mnav="1" aria-label="Mois suivant">›</button>`}
        </div>
        ${liste ? "" : `<div class="dv-seg pt-mseg"><button data-scope="mois" class="${tout ? "" : "on"}">Ce mois-ci</button><button data-scope="tout" class="${tout ? "on" : ""}">Depuis le début</button></div>`}
        <div class="dv-card pt-mdet"><h3>Heures par personne</h3>${c.pers.length
          ? c.pers.map(x => `<div class="row"><span>${esc(x.nom)}</span><small>${jours(x.j)}</small><b>${x.h} h</b></div>`).join("")
          : `<p class="small">Aucune heure sur ce chantier pour cette période.</p>`}
          <div class="row tot"><span>Total sur le chantier</span><b>${c.total} h</b></div></div>
        ${c.days.length ? `<div class="dv-card pt-mdet pt-mdays"><h3>Détail par jour</h3>${c.days.map(d => `<div class="pday">
          <b>${esc(frShort(d.date))}${tout ? " " + d.date.slice(0, 4) : ""}</b>${d.rows.map(r => `<div class="row"><span><em>${pad(r.from)}h – ${pad(r.to)}h</em> ${esc(r.pers)}${r.t ? `<small> · ${esc(r.t)}</small>` : ""}</span><b>${r.h} h</b></div>`).join("")}</div>`).join("")}</div>` : ""}
        <button class="btn big" data-mail="chantier">Envoyer la synthèse du chantier en PDF</button>`;
    },
    monthM() {
      if (this.chantier) return this.chantierM();
      if (this.person) return this.personM();
      const m = this.monthStats(this.month);
      const list = (titre, arr, vide, pers) => `<div class="dv-card pt-mdet"><h3>${titre}</h3>${arr.length
        ? arr.map(x => `<button class="row click" ${pers ? "data-person" : "data-chantier"}="${esc(x.nom)}"><span>${esc(x.lab || x.nom)}</span><small>${jours(x.j)}</small><b>${x.h} h</b><i>›</i></button>`).join("")
        : `<p class="small">${vide}</p>`}</div>`;
      return `
        <div class="pt-mdate">
          <button data-mnav="-1" aria-label="Mois précédent">‹</button>
          <label><b>${frMonth(this.month)}</b><span>Calculé tout seul</span></label>
          <button data-mnav="1" aria-label="Mois suivant">›</button>
        </div>
        ${list("1. Heures totales par personne", m.pers, "Aucune heure pointée ce mois-ci.", true)}
        ${m.pers.length ? `<p class="small pt-tip">Touchez une personne pour voir ses heures sur chaque chantier.</p>` : ""}
        ${list("2. Heures totales réalisées par chantier", m.ch, "Aucun chantier ce mois-ci.")}
        ${m.ch.length ? `<p class="small pt-tip">Touchez un chantier pour voir qui y a travaillé et combien de temps.</p>` : ""}
        <div class="dv-card pt-mdet"><h3>3. Total des heures du mois</h3><div class="row tot"><span>Total des heures du mois</span><b>${m.total} h</b></div></div>
        <button class="btn big" data-mail="mois">Envoyer le pointage du mois en PDF</button>`;
    },
    clickM(e) {
      if (current !== this || this.mode !== "m") return;
      const t = e.target;
      if (this.wz) return this.clickWz(e);
      const pr = t.closest("[data-person]"); if (pr) { this.person = pr.dataset.person; this.chantier = null; window.scrollTo(0, 0); return this.renderM(); }
      const chx = t.closest("[data-chantier]"); if (chx) { this.chantier = chx.dataset.chantier; this.chScope = this.view === "chantiers" ? "tout" : "mois"; this.person = null; window.scrollTo(0, 0); return this.renderM(); }
      const sc = t.closest("[data-scope]"); if (sc) { this.chScope = sc.dataset.scope; return this.renderM(); }
      if (t.closest("[data-person-back]")) { this.person = null; this.chantier = null; return this.renderM(); }
      const v = t.closest(".pt-mseg [data-v]");
      if (v) { this.person = null; this.chantier = null; this.view = v.dataset.v; if (this.view === "mois") this.month = this.date.slice(0, 7); return this.renderM(); }
      const n = t.closest("[data-mnav]");
      if (n) { if (this.view === "jour") this.date = addDays(this.date, +n.dataset.mnav); else this.month = addMonths(this.month, +n.dataset.mnav); return this.renderM(); }
      const ml = t.closest("[data-mail]"); if (ml) return this.sendMail(ml.dataset.mail);
      if (t.closest("[data-new]")) { if (!canEdit()) return; return this.openWz(); }
      if (t.closest("[data-cpopen]")) { if (!canEdit()) return; this.cpOpen = true; return this.renderM(); }
      if (t.closest("[data-cpclose]")) { this.cpOpen = false; return this.renderM(); }
      const cp = t.closest("[data-cpto]");
      if (cp) {
        const nom = tr(cp.dataset.cpto || this.el.querySelector("#ptCpNom")?.value);
        if (!nom) return toast("Choisissez ou écrivez le nom de la personne.");
        if (key(nom) === "rsg") return toast("Choisissez une autre personne que RSG.");
        const s = this.slotFor(this.date, nom); if (s < 0) return toast("Déjà 4 personnes pointées ce jour-là (RSG + 3).");
        if (this.hoursOf(this.doc(this.date, s)).length && !cp.classList.contains("armed")) {
          this.el.querySelectorAll("[data-cpto].armed").forEach(x => { x.classList.remove("armed"); x.textContent = x.dataset.cpto || "Copier"; });
          cp.classList.add("armed"); cp.textContent = "Confirmer ?";
          return toast(`${nom} a déjà des heures : les mêmes horaires seront remplacés. Touchez encore pour confirmer.`);
        }
        if (this.copyRSG(this.date, s, nom)) { this.cpOpen = false; this.renderM(); }
        return;
      }
      const del = t.closest("[data-del]");
      if (del) {
        if (!canEdit()) return;
        if (!del.classList.contains("armed")) {
          this.el.querySelectorAll(".pt-trash.armed").forEach(x => x.classList.remove("armed"));
          del.classList.add("armed"); clearTimeout(this.disarmT);
          this.disarmT = setTimeout(() => del.classList.remove("armed"), 4000); return;
        }
        const [s, hs] = del.dataset.del.split("|"), hours = hs.split(",").map(Number);
        this.edit(this.date, +s, x => hours.forEach(h => delete x.h[h]), true);
        toast(`Pointage supprimé (${hours.length} h)`); return this.renderM();
      }
      const b = t.closest("[data-blk]");
      if (b) {
        if (!canEdit()) return;
        const [s, hs] = b.dataset.blk.split("|"), hours = hs.split(",").map(Number), d = this.doc(this.date, +s), e0 = d.h[hours[0]];
        return this.openWz({ date: this.date, nom: this.label(d), cl: tr(e0.cl), c: tr(e0.c), t: tr(e0.t), d: e0.d || null, hours: new Set(hours), edit: { date: this.date, slot: +s, hours }, step: 4 });
      }
    },
    changeM(e) {
      if (current !== this || this.mode !== "m") return;
      if (e.target.id === "ptMDate" && e.target.value) { this.date = e.target.value; this.renderM(); }
      if (e.target.id === "wzDate" && e.target.value && this.wz) { this.wz.date = e.target.value; this.renderWz(); }
    },
    inputM(e) {
      if (current === this && e.target.id === "ptChSearchM") {
        this.chQ = e.target.value; const pos = e.target.selectionStart; this.renderM();
        const i = $("#ptChSearchM"); i && (i.focus(), i.setSelectionRange(pos, pos)); return;
      }
      if (current !== this || !this.wz) return;
      const i = e.target;
      if (i.id === "wzNom") { this.wz.nom = i.value; this.el.querySelectorAll("[data-pers]").forEach(b => b.classList.toggle("on", key(b.dataset.pers) === key(i.value))); }
      if (i.id === "wzCl") { this.wz.cl = i.value; this.el.querySelectorAll("[data-cl]").forEach(b => b.classList.toggle("on", key(b.dataset.cl) === key(i.value))); }
      if (i.id === "wzC") { this.wz.c = i.value; this.wz.d = matchDevis(this.wz.cl, i.value)?.id || null; this.el.querySelectorAll("[data-c]").forEach(b => b.classList.toggle("on", key(b.dataset.c) === key(i.value))); }
      if (i.id === "wzT") { this.wz.t = i.value; this.el.querySelectorAll("[data-t]").forEach(b => b.classList.toggle("on", key(b.dataset.t) === key(i.value))); }
      this.navWz();
    },

    /* ---------- assistant : qui → chantier → travail → heures ---------- */
    openWz(w) {
      this.wz = Object.assign({ step: 0, date: this.date, nom: "", cl: "", c: "", d: null, t: "", hours: new Set(), edit: null }, w || {});
      this.renderWz(); window.scrollTo(0, 0);
    },
    // Travail d'équipe : recopier toutes les heures de RSG du jour sur une autre personne
    copyRSG(date, s, nom) {
      const src = this.doc(date, 0).h || {}, hours = Object.keys(src).map(Number).filter(h => filled(src[h])).sort((a, b) => a - b);
      if (!hours.length) { toast("RSG n'a pas encore d'heures ce jour-là."); return false; }
      const ok = this.edit(date, s, x => { if (s && nom) x.nom = nom; hours.forEach(h => { x.h[h] = { ...src[h] }; }); }, true);
      if (ok) toast(`${hours.length} h de RSG copiée${hours.length > 1 ? "s" : ""} sur ${nom}`);
      return ok;
    },
    copyBoxM(docs) {
      if (!this.cpOpen) return `<button class="btn pt-cpbtn" data-cpopen>👥 Copier ces heures sur une autre personne</button>`;
      const k = this.known(), here = docs.filter(d => d.slot && this.name(d)).map(d => this.name(d));
      const names = [...new Map([...here, ...k.pers].filter(n => key(n) !== "rsg").map(n => [key(n), n])).values()].slice(0, 10);
      return `<div class="pt-cpbox"><b>Copier les heures de RSG sur :</b>
        ${names.length ? `<div class="dv-chips">${names.map(n => `<button data-cpto="${esc(n)}">${esc(n)}</button>`).join("")}</div>` : ""}
        <div class="pt-cpnew"><input id="ptCpNom" placeholder="Autre personne" autocomplete="off"><button class="btn primary" data-cpto="">Copier</button></div>
        <p class="dv-sub" style="margin:0">Mêmes heures, même client, chantier et travail. Ses heures déjà pointées aux mêmes horaires sont remplacées.</p>
        <button class="btn" data-cpclose>Annuler</button></div>`;
    },
    slotFor(date, nom) {
      if (key(nom) === "rsg") return 0;
      const docs = this.day(date);
      const same = docs.find(d => d.slot && key(this.name(d)) === key(nom)); if (same) return same.slot;
      const free = docs.find(d => d.slot && !this.name(d) && !this.hoursOf(d).length);
      return free ? free.slot : -1;
    },
    busyHours() {
      const w = this.wz, s = this.slotFor(w.date, w.nom); if (s < 0) return new Map();
      const d = this.doc(w.date, s), m = new Map();
      for (const h of this.hoursOf(d)) {
        if (w.edit && w.edit.date === w.date && w.edit.slot === s && w.edit.hours.includes(h)) continue;
        m.set(h, d.h[h]);
      }
      return m;
    },
    renderWz() {
      const w = this.wz, k = this.known(), rel = relDay(w.date);
      const steps = `<div class="dv-steps">${[0, 1, 2, 3, 4].map(i => `<i class="${i <= w.step ? "on" : ""}"></i>`).join("")}</div>`;
      let h = "";
      if (w.step === 0) {
        const t = isoToday(), y = addDays(t, -1);
        const people = ["RSG", ...k.pers.filter(p => key(p) !== "rsg")];
        const dayDocs = this.day(w.date);
        const hoursFor = n => { const d = dayDocs.find(x => key(this.label(x)) === key(n)); return d ? this.hoursOf(d).length : 0; };
        h = `<p class="dv-q">Qui a travaillé ?</p>
          <div class="dv-chips pt-when">
            <button data-date="${t}" class="${w.date === t ? "on" : ""}">Aujourd'hui</button>
            <button data-date="${y}" class="${w.date === y ? "on" : ""}">Hier</button>
            <label class="pt-other ${w.date !== t && w.date !== y ? "on" : ""}">${w.date !== t && w.date !== y ? frShort(w.date) : "Autre jour"}<input type="date" id="wzDate" value="${w.date}"></label>
          </div>
          <div class="dv-pick">${people.map(p => { const n = hoursFor(p);
            return `<button data-pers="${esc(p)}" class="${key(p) === key(w.nom) ? "on" : ""}"><span class="av${key(p) === "rsg" ? " rsg" : ""}">${key(p) === "rsg" ? "RSG" : esc(initials(p))}</span><span><b>${esc(p)}</b><span>${n ? `Déjà ${n} h pointée${n > 1 ? "s" : ""} ${rel ? rel.toLowerCase() : "ce jour-là"}` : key(p) === "rsg" ? "Vous" : "Personne déjà pointée"}</span></span></button>`; }).join("")}</div>
          <div class="field"><label for="wzNom">Autre personne</label><input id="wzNom" placeholder="Prénom ou nom" autocomplete="off" value="${people.some(p => key(p) === key(w.nom)) ? "" : esc(w.nom)}"></div>`;
      } else if (w.step === 1) {
        const avec = k.cls.filter(c => devisOf(c).length);
        h = `<p class="dv-q">Pour quel client ?</p><p class="dv-sub">${esc(w.nom)} · ${esc(frShort(w.date))} · facultatif (ex. travail à l'atelier)</p>
          <div class="field"><label for="wzCl">Client</label><input id="wzCl" placeholder="Client enregistré ou nouveau client" autocomplete="off" list="wzClL" value="${esc(w.cl)}"><datalist id="wzClL">${k.cls.slice(0, 80).map(c => `<option value="${esc(c)}">`).join("")}</datalist></div>
          ${k.cls.length ? `<div class="pt-lbl">Clients</div><div class="dv-chips">${[...new Set([...k.cls.slice(0, 6), ...avec.slice(0, 6)])].slice(0, 10).map(c => `<button data-cl="${esc(c)}" class="${key(c) === key(w.cl) ? "on" : ""}">${esc(c)}${devisOf(c).length ? ` <i class="pt-lk">devis</i>` : ""}</button>`).join("")}</div>` : ""}`;
      } else if (w.step === 2) {
        const dvs = devisOf(w.cl), mine = k.chOf(w.cl).filter(c => !dvs.some(d => key(chLabel(d)) === key(c)));
        const others = k.ch.filter(c => !mine.some(x => key(x) === key(c)) && !dvs.some(d => key(chLabel(d)) === key(c))).slice(0, 8);
        h = `<p class="dv-q">Sur quel chantier ?</p><p class="dv-sub">${esc(w.nom)} · ${esc(w.cl || "sans client")}</p>
          <div class="field"><label for="wzC">Chantier</label><input id="wzC" placeholder="ex. Garde-corps terrasse, Atelier…" autocomplete="off" value="${esc(w.c)}"></div>
          ${dvs.length ? `<div class="pt-lbl">Devis de ${esc(w.cl)}${dvs.length > 1 ? " : choisissez le bon" : ""}</div><div class="pt-dvl">${dvs.map(d => `<button data-cdv="${d.id}" class="${w.d === d.id ? "on" : ""}"><b>${esc(tr(d.client?.ref) || d.numero)}</b><span class="n">Devis ${esc(d.numero)}${d.statut === "accepte" ? " · accepté" : d.statut === "envoye" ? " · envoyé" : d.statut === "brouillon" ? " · brouillon" : ""}</span><span>${esc(devisDesc(d))}</span></button>`).join("")}</div>` : ""}
          ${mine.length ? `<div class="pt-lbl">Chantiers déjà pointés pour ${esc(w.cl)}</div><div class="dv-chips">${mine.slice(0, 8).map(c => `<button data-c="${esc(c)}" class="${key(c) === key(w.c) ? "on" : ""}">${esc(c)}</button>`).join("")}</div>` : ""}
          ${others.length ? `<div class="pt-lbl">Chantiers récents</div><div class="dv-chips">${others.map(c => `<button data-c="${esc(c)}" class="${key(c) === key(w.c) ? "on" : ""}">${esc(c)}</button>`).join("")}</div>` : ""}`;
      } else if (w.step === 3) {
        const sug = [...new Map([...devisTravaux(w.d), ...(w.c ? k.trv(w.c) : [])].map(v => [key(v), v])).values()].slice(0, 10), wd = w.d && store.get("devis", w.d);
        h = `<p class="dv-q">Qu'est-ce qui a été fait ?</p><p class="dv-sub">${esc(w.nom)} · ${esc(w.c || SANS)}${wd ? ` · <span class="pt-lk">devis ${esc(wd.numero)}</span>` : ""}</p>
          <div class="field"><label for="wzT">Travail effectué</label><textarea id="wzT" rows="3" placeholder="ex. Pose garde-corps">${esc(w.t)}</textarea></div>
          ${sug.length ? `<div class="pt-lbl">${w.d ? "Lignes du devis et travaux déjà faits" : "Déjà fait sur ce chantier"}</div><div class="dv-chips">${sug.map(t => `<button data-t="${esc(t)}" class="${key(t) === key(w.t) ? "on" : ""}">${esc(t)}</button>`).join("")}</div>` : ""}`;
      } else {
        const busy = this.busyHours();
        const pre = [["Matin", "8h – 12h", [8, 9, 10, 11]], ["Après-midi", "13h – 17h", [13, 14, 15, 16]], ["Journée", "8h – 12h + 13h – 17h", [8, 9, 10, 11, 13, 14, 15, 16]]];
        const same = a => a.length === w.hours.size && a.every(x => w.hours.has(x));
        h = `<p class="dv-q">Quelles heures ?</p><p class="dv-sub pt-hsub">${w.anchor != null
            ? `Début : <b>${pad(w.anchor)}h</b>. Touchez maintenant la <b>dernière heure travaillée</b> : tout sera pointé entre les deux.`
            : `Touchez l'heure de début, puis la dernière heure travaillée : toutes les heures entre les deux sont pointées. Touchez une heure rouge pour l'enlever.`}</p>
          <div class="pt-pre">${pre.map(([a, b, hs]) => `<button data-pre="${hs.join(",")}" class="${same(hs) ? "on" : ""}"><b>${a}</b><span>${b}</span></button>`).join("")}</div>
          <div class="pt-hgrid">${HOURS.map(x => { const bz = busy.get(x), on = w.hours.has(x);
            return `<button data-hour="${x}" class="${on ? "on" : ""}${w.anchor === x ? " anchor" : ""}${bz ? " busy" : ""}${x < 6 || x > 20 ? " night" : ""}" aria-pressed="${on}"><b>${pad(x)}h</b><span>${bz ? esc(tr(bz.c) || tr(bz.t)).slice(0, 14) : `– ${pad(x + 1)}h`}</span></button>`; }).join("")}</div>
          ${[...w.hours].some(x => busy.has(x)) ? `<p class="pt-warn">Les heures en gris étaient déjà pointées : elles seront remplacées.</p>` : ""}
          ${w.edit ? `<button class="btn danger pt-del" data-wz="del">Supprimer ces heures</button>` : ""}`;
      }
      this.el.innerHTML = `<div class="dv-m pt-wz">${steps}${h}</div>
        <div class="dv-nav"><button class="btn" data-wz="back">${w.step ? "Retour" : "Annuler"}</button><div class="tt" id="wzSum"></div><button class="btn primary" data-wz="next" id="wzNext"></button></div>`;
      this.navWz();
    },
    navWz() {
      const w = this.wz, sum = this.el.querySelector("#wzSum"), nx = this.el.querySelector("#wzNext"); if (!sum) return;
      const n = w.hours.size;
      sum.innerHTML = w.step === 4 ? `${esc(w.nom)} · ${esc(this.ranges(w.hours) || "aucune heure")}<b>${n} h</b>` : `${esc(relDay(w.date) || frShort(w.date))}<b>${esc(w.nom || "—")}</b>`;
      nx.textContent = w.step === 4 ? "Enregistrer" : "Suivant";
      nx.disabled = (w.step === 0 && !tr(w.nom)) || (w.step === 4 && !n);
    },
    ranges(set) {
      const hs = [...set].sort((a, b) => a - b), out = [];
      for (const h of hs) { const r = out.at(-1); if (r && r[1] === h) r[1] = h + 1; else out.push([h, h + 1]); }
      return out.map(([a, b]) => `${pad(a)}h–${pad(b)}h`).join(", ");
    },
    clickWz(e) {
      const w = this.wz, t = e.target;
      const d = t.closest("[data-date]"); if (d) { w.date = d.dataset.date; return this.renderWz(); }
      const p = t.closest("[data-pers]"); if (p) { w.nom = p.dataset.pers; return this.next(); }
      const cl = t.closest("[data-cl]"); if (cl) { w.cl = cl.dataset.cl; return this.next(); }
      const cd = t.closest("[data-cdv]"); if (cd) { const dv = store.get("devis", cd.dataset.cdv); if (dv) { w.c = chLabel(dv); w.d = dv.id; } return this.next(); }
      const c = t.closest("[data-c]"); if (c) { w.c = c.dataset.c; w.d = matchDevis(w.cl, w.c)?.id || null; return this.next(); }
      const tt = t.closest("[data-t]"); if (tt) { w.t = tt.dataset.t; return this.next(); }
      const pr = t.closest("[data-pre]"); if (pr) { w.hours = new Set(pr.dataset.pre.split(",").map(Number)); w.anchor = null; return this.renderWz(); }
      const hb = t.closest("[data-hour]");
      if (hb) {
        const x = +hb.dataset.hour;
        if (w.anchor == null) {
          if (w.hours.has(x)) w.hours.delete(x);           // heure déjà pointée : on l'enlève
          else { w.hours.add(x); w.anchor = x; }           // heure de début
        } else if (x === w.anchor) { w.hours.delete(x); w.anchor = null; }
        else {                                               // dernière heure : tout l'intervalle
          for (let i = Math.min(x, w.anchor); i <= Math.max(x, w.anchor); i++) w.hours.add(i);
          w.anchor = null;
        }
        return this.renderWz();
      }
      const a = t.closest("[data-wz]"); if (!a) return;
      if (a.dataset.wz === "back") { if (w.step) { w.step--; this.renderWz(); } else this.closeWz(); }
      else if (a.dataset.wz === "next") this.next();
      else if (a.dataset.wz === "del") {
        if (!a.classList.contains("armed")) { a.classList.add("armed"); a.textContent = "Confirmer la suppression"; return; }
        this.edit(w.edit.date, w.edit.slot, x => w.edit.hours.forEach(h => delete x.h[h]), true);
        toast(`${w.edit.hours.length} h supprimée${w.edit.hours.length > 1 ? "s" : ""}`); this.closeWz();
      }
    },
    next() {
      const w = this.wz;
      if (w.step === 0) {
        w.nom = tr(w.nom); if (!w.nom) return;
        if (key(w.nom) === "rsg") w.nom = "RSG";
        if (this.slotFor(w.date, w.nom) < 0 && !(w.edit && key(this.label(this.doc(w.edit.date, w.edit.slot))) === key(w.nom)))
          return toast("Déjà 4 personnes pointées ce jour-là (RSG + 3), comme sur la feuille de pointage.");
      }
      if (w.step === 1) {
        w.cl = tr(w.cl);
        const dvs = devisOf(w.cl);                                  // un seul devis pour ce client : son chantier est présélectionné
        if (dvs.length === 1 && !w.c) { w.c = chLabel(dvs[0]); w.d = dvs[0].id; }
      }
      if (w.step === 2) { w.c = tr(w.c); w.d = matchDevis(w.cl, w.c)?.id || null; }
      if (w.step === 3) { w.t = tr(w.t); if (!w.c && !w.t && !w.cl) return toast("Indiquez au moins le client, le chantier ou le travail effectué."); }
      if (w.step < 4) { w.step++; this.renderWz(); window.scrollTo(0, 0); return; }
      this.saveWz();
    },
    saveWz() {
      const w = this.wz, hours = [...w.hours].sort((a, b) => a - b);
      if (w.edit) this.edit(w.edit.date, w.edit.slot, x => w.edit.hours.forEach(h => delete x.h[h]), true);
      const s = this.slotFor(w.date, w.nom);
      if (s < 0) return toast("Déjà 4 personnes pointées ce jour-là (RSG + 3).");
      const ok = this.edit(w.date, s, x => { if (s) x.nom = w.nom; hours.forEach(h => { x.h[h] = linkOf({ cl: w.cl, c: w.c, t: w.t }); }); }, true);
      if (!ok) return;
      toast(`${hours.length} h pointée${hours.length > 1 ? "s" : ""} pour ${w.nom}`);
      this.date = w.date; this.view = "jour"; this.closeWz();
    },
    closeWz() { this.wz = null; this.mountM(); window.scrollTo(0, 0); },
  };

  window.pointageTab = tab;
})();
