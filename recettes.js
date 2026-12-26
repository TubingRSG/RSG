/* =====================================================================
   RSG — Comptabilité › sous-onglet « Livre des recettes »
   Une ligne par chantier encaissé (voyant « Encaissé » de la Synthèse
   chantiers), dans l'ordre des dates d'encaissement :
   date · client · n° de devis · montant · mode de paiement.
   Le détail des travaux n'est pas recopié : il est dans le devis (bouton ↗).
   Le mode de paiement se choisit ici ou dans la fiche du chantier.
   ===================================================================== */
"use strict";
(function () {
  const S = () => window.comptaSynthese;
  const MODES = ["Virement", "Chèque", "Espèces", "Carte bancaire", "Autre"];

  function lignes(y) {
    const s = S();
    return s.chantiers().map(n => s.stats(n))
      .filter(x => x.enc && x.encLe && x.encLe.startsWith(y))
      .sort((a, b) => a.encLe.localeCompare(b.encLe) || a.nom.localeCompare(b.nom, "fr"))
      .map(x => ({ x, nom: x.nom, date: x.encLe, client: x.dv?.client?.nom || "", numero: x.dv?.numero || "", devisId: x.dv?.id || "",
        montant: x.prix, mode: x.c.paiement || "" }));
  }
  // toutes les années où il y a eu un encaissement, plus l'année en cours et celle affichée
  function annees(cur) {
    const s = S(), ys = new Set([s.isoToday().slice(0, 4), cur]);
    for (const n of s.chantiers()) { const x = s.stats(n); if (x.enc && x.encLe) ys.add(x.encLe.slice(0, 4)); }
    return [...ys].sort().reverse();
  }
  const modeSel = (nom, v) => `<select data-rc-mode="${esc(nom)}" aria-label="Mode de paiement" class="${v ? "" : "todo"}">
      <option value="">— choisir —</option>${MODES.map(m => `<option ${v === m ? "selected" : ""}>${m}</option>`).join("")}</select>`;

  const R = {
    y: null, MODES, modeSel,

    html() {
      const s = S(), money = s.money, m = s.mobile();
      this.y ||= s.isoToday().slice(0, 4);
      const L = lignes(this.y), tot = s.r2(L.reduce((a, l) => a + (l.montant || 0), 0));
      const sansMode = L.filter(l => !l.mode).length, sansDevis = L.filter(l => !l.numero).length, sansPrix = L.filter(l => l.montant == null).length;
      const dv = l => l.numero ? `<button class="rc-dv" data-rc-dv="${esc(l.devisId)}" title="Ouvrir le devis">${esc(l.numero)} ↗</button>` : `<span class="todo">sans devis</span>`;
      const rows = m
        ? L.map(l => `<div class="dv-card rc-card">
            <div class="rc-top"><b>${s.fr(l.date)}</b><em>${l.montant != null ? money(l.montant) : `<span class="todo">Prix ?</span>`}</em></div>
            <div class="rc-mid"><span>${esc(l.client || l.nom)}</span>${dv(l)}</div>
            ${modeSel(l.nom, l.mode)}</div>`).join("")
        : `<table class="an-t rc-t"><thead><tr><th>Date d'encaissement</th><th>Client</th><th>N° de devis</th><th>Montant</th><th>Mode de paiement</th></tr></thead><tbody>
            ${L.map(l => `<tr><td>${s.fr(l.date)}</td><td>${esc(l.client || l.nom)}</td><td>${dv(l)}</td><td class="b">${l.montant != null ? money(l.montant) : `<span class="todo">Prix ?</span>`}</td><td>${modeSel(l.nom, l.mode)}</td></tr>`).join("")}
          </tbody><tfoot><tr><td colspan="3">Total ${this.y} (${L.length} encaissement${L.length > 1 ? "s" : ""})</td><td>${money(tot)}</td><td></td></tr></tfoot></table>`;
      const warn = [sansMode ? `${sansMode} sans mode de paiement` : "", sansDevis ? `${sansDevis} sans devis lié` : "", sansPrix ? `${sansPrix} sans prix` : ""].filter(Boolean).join(" · ");
      return `<div class="an rc">
        <div class="an-bar">
          <div class="cp-mnav"><button class="btn" data-rc-y="-1" aria-label="Année précédente">‹</button><label class="sy-year"><select data-rc-year aria-label="Année">${annees(this.y).map(y => `<option ${y === this.y ? "selected" : ""}>${y}</option>`).join("")}</select></label><button class="btn" data-rc-y="1" aria-label="Année suivante">›</button></div>
          <p class="sy-note">Une ligne par chantier encaissé, dans l'ordre des dates. Le détail des travaux est dans le devis.</p>
          <span class="sy-pdfbtns"><button class="btn primary" data-rc-mail ${L.length ? "" : "disabled"}>Envoyer en PDF par mail</button><button class="btn" data-rc-pdf ${L.length ? "" : "disabled"}>Enregistrer en PDF</button></span>
        </div>
        ${warn ? `<p class="sy-warn">À compléter : ${warn}.</p>` : ""}
        ${L.length ? (m ? `<div class="sy-kv tot rc-tot"><span>Total ${this.y} (${L.length})</span><b>${money(tot)}</b></div>` + rows : `<div class="dv-card sy-card">${rows}</div>`)
          : `<div class="dv-card cp-empty"><b>Aucun encaissement en ${this.y}.</b><span>Un chantier s'inscrit ici quand son voyant « Encaissé » est allumé dans « Synthèse chantiers ».</span></div>`}
      </div>`;
    },

    sheet(y = this.y) {
      const s = S(), money = s.money, L = lignes(y), tot = s.r2(L.reduce((a, l) => a + (l.montant || 0), 0)), LOGO = window.RSG_LOGO_DEVIS || "logo-devis.png";
      return `<div class="pt pt-pdf"><div class="pt-sheet pt-msheet sy-sheet an-sheet" style="width:794px">
        <div class="pt-title"><img src="${LOGO}" alt="RSG"><div><b>LIVRE DES RECETTES ${y}</b><span>RSG – Réalisations Soudures Générales · encaissements dans l'ordre des dates</span></div></div>
        <table class="pt-sum rc-pt"><thead><tr><th>Date</th><th>Client</th><th>N° de devis</th><th>Montant</th><th>Mode de paiement</th></tr></thead><tbody>
          ${L.length ? L.map(l => `<tr><td>${s.fr(l.date)}</td><td>${esc(l.client || l.nom)}</td><td>${esc(l.numero || "—")}</td><td class="b">${l.montant != null ? money(l.montant) : "—"}</td><td>${esc(l.mode || "—")}</td></tr>`).join("") : `<tr><td colspan="5" class="empty">Aucun encaissement.</td></tr>`}
          <tr class="an-ptot"><td colspan="3">Total ${y}</td><td>${money(tot)}</td><td></td></tr>
        </tbody></table>
        <p class="sy-pdffoot">Édité le ${new Date().toLocaleDateString("fr-FR")} · RSG – Réalisations Soudures Générales</p>
      </div></div>`;
    },
    // Sauvegarde générale (Réglages) : le livre de chaque année concernée, en PDF et en tableau (CSV pour Excel)
    exportJobs(p) {
      const ys = annees(S().isoToday().slice(0, 4)).filter(y => lignes(y).length && (!p || (y >= p.from.slice(0, 4) && y <= p.to.slice(0, 4))));
      const csv = y => { const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`, n = v => v == null ? "" : Number(v).toFixed(2).replace(".", ",");
        return new Blob(["\ufeff" + [["Date d'encaissement", "Client", "N° de devis", "Montant", "Mode de paiement"].map(q).join(";"),
          ...lignes(y).map(l => [S().fr(l.date), l.client || l.nom, l.numero, n(l.montant), l.mode].map(q).join(";"))].join("\r\n")], { type: "text/csv" }); };
      return ys.flatMap(y => [
        { path: `Comptabilité/Livre des recettes/Livre des recettes ${y}.pdf`, make: () => window.devisKit.makePDF({}, { html: this.sheet(y), title: `Livre des recettes ${y}` }) },
        { path: `Comptabilité/Livre des recettes/Livre des recettes ${y}.csv`, make: async () => csv(y) }]);
    },
    meta() { return { html: this.sheet(), name: `Livre des recettes ${this.y} RSG.pdf`, title: `Livre des recettes ${this.y}` }; },
    async pdf(btn) {
      btn.disabled = true; btn.textContent = "Création du PDF…";
      try { await window.devisKit.savePDF({}, this.meta()); }
      catch (e) { toast(e.message || "PDF impossible."); }
      finally { btn.disabled = false; btn.textContent = "Enregistrer en PDF"; }
    },

    onClick(e, tab) {
      const t = e.target;
      const y = t.closest("[data-rc-y]"); if (y) { this.y = String(+this.y + +y.dataset.rcY); return tab.render(true); }
      const d = t.closest("[data-rc-dv]"); if (d) return window.devisTab?.openId(d.dataset.rcDv);
      const pb = t.closest("[data-rc-pdf]"); if (pb) return this.pdf(pb);
      if (t.closest("[data-rc-mail]")) { const P = window.pointageTab; if (!P?.pdfMail) return;
        return P.pdfMail({ ...this.meta(), what: `du livre des recettes ${this.y}`, texts: { subject: `Livre des recettes ${this.y} – RSG` } }); }
    },
    async onChange(e, tab) {
      const t = e.target;
      if (t.matches("[data-rc-year]")) { this.y = t.value; return tab.render(true); }
      if (t.matches("[data-rc-mode]")) { if (await S().saveConf(t.dataset.rcMode, { paiement: t.value || null })) toast("Mode de paiement enregistré"); return tab.render(true); }
    },
  };

  window.comptaRecettes = R;
})();
