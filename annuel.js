/* =====================================================================
   RSG — Comptabilité › sous-onglet « Synthèse annuelle »
   Un chantier compte dans le mois où il est ENCAISSÉ (voyant d'encaissement
   de la Synthèse chantiers, avec sa date). Pour l'année choisie :
   • totaux : chiffre d'affaires encaissé HT, charges sociales, achats HT,
     autres personnes, bénéfice net, gain de RSG par jour et par heure ;
   • tableau mois par mois ;
   • chiffre d'affaires à déclarer (revente / prestation) par mois ou par trimestre ;
   • classement des chantiers encaissés ;
   • chantiers vendus pas encore encaissés (avec leur voyant) ;
   • PDF de l'année.
   Tout est recalculé à partir de la Synthèse chantiers (aucune donnée en plus).
   ===================================================================== */
"use strict";
(function () {
  const S = () => window.comptaSynthese;
  const MOIS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

  function year(y) {
    const s = S(), r2 = s.r2;
    const all = s.chantiers().map(n => s.stats(n));
    const enc = all.filter(x => x.enc && x.encLe && x.encLe.startsWith(y));
    const attente = all.filter(x => !x.enc && x.prix != null);
    const sum = (l, f) => r2(l.reduce((a, x) => a + (f(x) || 0), 0));
    const tot = l => {
      const rj = sum(l, x => x.rsg?.j), rh = sum(l, x => x.rsg?.h), net = sum(l, x => x.net);
      return { n: l.length, ca: sum(l, x => x.prix), vente: sum(l, x => x.vente), presta: sum(l, x => x.presta),
        cv: sum(l, x => x.cv), cp: sum(l, x => x.cp), charges: sum(l, x => x.charges), achats: sum(l, x => x.achats),
        autres: sum(l, x => x.coutAutres), net, rj, rh, rsgJour: rj ? r2(net / rj) : null, rsgHeure: rh ? r2(net / rh) : null,
        incomplets: l.filter(x => x.net == null).length };
    };
    const months = MOIS.map((m, i) => { const ym = `${y}-${String(i + 1).padStart(2, "0")}`; return { ym, m, ...tot(enc.filter(x => x.encLe.startsWith(ym))) }; });
    const trims = [0, 1, 2, 3].map(q => { const l = enc.filter(x => Math.floor((+x.encLe.slice(5, 7) - 1) / 3) === q); return { q: q + 1, ...tot(l) }; });
    return { y, enc: enc.sort((a, b) => (b.net ?? -1e12) - (a.net ?? -1e12)), attente, T: tot(enc), months, trims };
  }

  const A = {
    y: null, decl: "mois",

    html() {
      const s = S(), money = s.money, m = s.mobile();
      this.y ||= s.isoToday().slice(0, 4);
      const Y = year(this.y), T = Y.T;
      const kpi = (l, v, cls = "", more = "") => `<div class="an-k ${cls}"><span>${l}</span><b>${v}</b>${more}</div>`;
      const dot = x => `<i class="sy-dot ${x.enc ? "ok" : "no"}"></i>`;
      const monthRows = Y.months.map(r => `<tr class="${r.n ? "" : "zero"}"><td>${r.m}</td><td>${r.n || ""}</td><td>${r.n ? money(r.ca) : "—"}</td>
          ${m ? "" : `<td>${r.n ? money(r.charges) : ""}</td><td>${r.n ? money(r.achats) : ""}</td><td>${r.n ? money(r.autres) : ""}</td>`}
          <td class="b ${r.net < 0 ? "neg" : ""}">${r.n ? money(r.net) : ""}</td></tr>`).join("");
      const declRows = (this.decl === "mois" ? Y.months.map(r => ({ l: r.m, ...r })) : Y.trims.map(r => ({ l: `${r.q}ᵉ trimestre`, ...r })))
        .map(r => `<tr class="${r.n ? "" : "zero"}"><td>${r.l}</td><td>${r.n ? money(r.vente) : "—"}</td><td>${r.n ? money(r.presta) : "—"}</td><td class="b">${r.n ? money(r.charges) : ""}</td></tr>`).join("");
      return `<div class="an">
        <div class="an-bar">
          <div class="cp-mnav"><button class="btn" data-an-y="-1" aria-label="Année précédente">‹</button><b>${this.y}</b><button class="btn" data-an-y="1" aria-label="Année suivante">›</button></div>
          <p class="sy-note">Seuls les chantiers encaissés sont comptés.</p>
          <span class="sy-pdfbtns"><button class="btn primary" data-an-mail ${T.n ? "" : "disabled"}>Envoyer en PDF par mail</button><button class="btn" data-an-pdf ${T.n ? "" : "disabled"}>Enregistrer l'année en PDF</button></span>
        </div>
        ${T.incomplets ? `<p class="sy-warn">${T.incomplets} chantier${T.incomplets > 1 ? "s" : ""} encaissé${T.incomplets > 1 ? "s" : ""} sans répartition revente / prestation : charges et bénéfice incomplets.</p>` : ""}
        <div class="an-kpis">
          ${kpi("Chiffre d'affaires encaissé HT", money(T.ca), "dark")}
          ${kpi("Charges sociales", "− " + money(T.charges), "", `<small class="an-det">Prestation : − ${money(T.cp)}</small><small class="an-det">Revente : − ${money(T.cv)}</small>`)}
          ${kpi("Factures et tickets HT", "− " + money(T.achats))}
          ${kpi("Autres personnes", "− " + money(T.autres))}
          ${kpi("Bénéfice net", money(T.net), T.net < 0 ? "neg" : "pos")}
          ${kpi("Chantiers encaissés", T.n)}
        </div>
        ${T.rj || T.rh ? `<div class="sy-rsg an-rsg"><span>Ce que gagne RSG sur l'année (${s.j(T.rj)}, ${s.h(T.rh)})</span>
          <div><b>${money(T.rsgJour)}</b><small>par jour</small></div><div><b>${money(T.rsgHeure)}</b><small>par heure</small></div></div>` : ""}

        <div class="an-grid">
          <div class="dv-card sy-card">
            <h3>Mois par mois</h3>
            <div class="an-scroll"><table class="an-t"><thead><tr><th>Mois</th><th>Ch.</th><th>CA HT</th>${m ? "" : "<th>Charges</th><th>Achats HT</th><th>Autres</th>"}<th>Bénéfice</th></tr></thead>
              <tbody>${monthRows}</tbody>
              <tfoot><tr><td>Total ${this.y}</td><td>${T.n}</td><td>${money(T.ca)}</td>${m ? "" : `<td>${money(T.charges)}</td><td>${money(T.achats)}</td><td>${money(T.autres)}</td>`}<td>${money(T.net)}</td></tr></tfoot></table></div>
          </div>

          <div class="dv-card sy-card">
            <h3>Chiffre d'affaires à déclarer</h3>
            <div class="sy-scope an-decl"><button data-an-decl="mois" class="${this.decl === "mois" ? "on" : ""}">Par mois</button><button data-an-decl="trim" class="${this.decl === "trim" ? "on" : ""}">Par trimestre</button></div>
            <div class="an-scroll"><table class="an-t"><thead><tr><th>${this.decl === "mois" ? "Mois" : "Trimestre"}</th><th>Revente</th><th>Prestation</th><th>Charges</th></tr></thead>
              <tbody>${declRows}</tbody>
              <tfoot><tr><td>Total ${this.y}</td><td>${money(T.vente)}</td><td>${money(T.presta)}</td><td>${money(T.charges)}</td></tr></tfoot></table></div>
            <p class="sy-note">Revente × ${s.pct(s.taux().vente)}, prestation × ${s.pct(s.taux().presta)}. Montants HT, selon la répartition faite sur chaque chantier.</p>
          </div>
        </div>

        <div class="dv-card sy-card">
          <h3>Chantiers encaissés en ${this.y}, du plus rentable au moins rentable</h3>
          ${Y.enc.length ? Y.enc.map((x, i) => `<div class="an-ch">
              <span class="r">${i + 1}</span>
              <button class="an-open" data-an-open="${esc(x.nom)}"><b>${dot(x)}${esc(x.label)}</b><small>encaissé le ${s.fr(x.encLe)} · vendu ${money(x.prix)}${x.marge != null ? ` · ${String(x.marge).replace(".", ",")} %` : ""}</small></button>
              <em class="${x.net == null ? "todo" : x.net < 0 ? "neg" : "pos"}">${x.net != null ? money(x.net) : "À répartir"}</em></div>`).join("")
            : `<p class="sy-note">Aucun chantier encaissé en ${this.y}. Allumez le voyant « Encaissé » dans « Synthèse chantiers ».</p>`}
        </div>

        <div class="dv-card sy-card">
          <h3>Vendus, pas encore encaissés</h3>
          ${Y.attente.length ? Y.attente.map(x => `<div class="an-ch">
              <button class="sy-encbtn mini" data-sy-enc="${esc(x.nom)}"><i class="sy-dot no"></i>Non encaissé</button>
              <button class="an-open" data-an-open="${esc(x.nom)}"><b>${esc(x.label)}</b><small>vendu ${money(x.prix)}${x.dv ? " · devis " + esc(x.dv.numero) : ""}</small></button>
              <em>${money(x.prix)}</em></div>`).join("") + `<div class="sy-kv tot"><span>Reste à encaisser</span><b>${money(Y.attente.reduce((a, x) => a + x.prix, 0))}</b></div>`
            : `<p class="sy-note">Rien en attente : tous les chantiers vendus sont encaissés.</p>`}
        </div>
      </div>`;
    },

    sheet() {
      const s = S(), money = s.money, Y = year(this.y), T = Y.T, L = window.RSG_LOGO_DEVIS || "logo-devis.png";
      return `<div class="pt pt-pdf"><div class="pt-sheet pt-msheet sy-sheet an-sheet" style="width:794px">
        <div class="pt-title"><img src="${L}" alt="RSG"><div><b>SYNTHÈSE ANNUELLE ${this.y}</b><span>Chantiers encaissés en ${this.y}</span></div></div>
        <h2>1. Résultat de l'année</h2>
        <table class="pt-sum sy-t2"><tbody>
          <tr><td>Chiffre d'affaires encaissé HT (${T.n} chantier${T.n > 1 ? "s" : ""})</td><td class="b">${money(T.ca)}</td></tr>
          <tr><td>− Charges sociales (revente ${money(T.cv)} · prestation ${money(T.cp)})</td><td class="b">− ${money(T.charges)}</td></tr>
          <tr><td>− Factures et tickets HT</td><td class="b">− ${money(T.achats)}</td></tr>
          <tr><td>− Autres personnes</td><td class="b">− ${money(T.autres)}</td></tr>
        </tbody></table>
        <div class="pt-total sy-tot"><span>Bénéfice net ${this.y}</span><b>${money(T.net)}</b></div>
        ${T.rj || T.rh ? `<div class="sy-pdfrsg">Ce que gagne RSG : <b>${money(T.rsgJour)} par jour</b> (${s.j(T.rj)}) · <b>${money(T.rsgHeure)} par heure</b> (${s.h(T.rh)})</div>` : ""}
        <h2>2. Mois par mois</h2>
        <table class="pt-sum an-pt"><thead><tr><th>Mois</th><th>CA HT</th><th>Revente</th><th>Prestation</th><th>Charges</th><th>Achats HT</th><th>Autres</th><th>Bénéfice</th></tr></thead><tbody>
          ${Y.months.map(r => `<tr><td>${r.m}</td><td>${r.n ? money(r.ca) : "—"}</td><td>${r.n ? money(r.vente) : ""}</td><td>${r.n ? money(r.presta) : ""}</td><td>${r.n ? money(r.charges) : ""}</td><td>${r.n ? money(r.achats) : ""}</td><td>${r.n ? money(r.autres) : ""}</td><td class="b">${r.n ? money(r.net) : ""}</td></tr>`).join("")}
          <tr class="an-ptot"><td>Total</td><td>${money(T.ca)}</td><td>${money(T.vente)}</td><td>${money(T.presta)}</td><td>${money(T.charges)}</td><td>${money(T.achats)}</td><td>${money(T.autres)}</td><td>${money(T.net)}</td></tr>
        </tbody></table>
        <h2>3. Chiffre d'affaires à déclarer par trimestre</h2>
        <table class="pt-sum an-pt4"><thead><tr><th>Trimestre</th><th>Revente</th><th>Prestation</th><th>Charges</th></tr></thead><tbody>
          ${Y.trims.map(r => `<tr><td>${r.q}ᵉ trimestre</td><td>${money(r.vente)}</td><td>${money(r.presta)}</td><td class="b">${money(r.charges)}</td></tr>`).join("")}
        </tbody></table>
        <h2>4. Chantiers encaissés</h2>
        <table class="pt-sum an-pt4"><thead><tr><th>Chantier</th><th>Encaissé le</th><th>Vendu HT</th><th>Bénéfice</th></tr></thead><tbody>
          ${Y.enc.length ? Y.enc.map(x => `<tr><td>${esc(x.label)}</td><td>${s.fr(x.encLe)}</td><td>${money(x.prix)}</td><td class="b">${x.net != null ? money(x.net) : "à répartir"}</td></tr>`).join("") : `<tr><td colspan="4" class="empty">Aucun chantier encaissé.</td></tr>`}
        </tbody></table>
        ${Y.attente.length ? `<p class="sy-pdffoot" style="text-align:left">Reste à encaisser : ${money(Y.attente.reduce((a, x) => a + x.prix, 0))} (${Y.attente.map(x => esc(x.label)).join(", ")}).</p>` : ""}
        <p class="sy-pdffoot">Édité le ${new Date().toLocaleDateString("fr-FR")} · RSG – Réalisations Soudures Générales</p>
      </div></div>`;
    },
    async pdf(btn) {
      btn.disabled = true; btn.textContent = "Création du PDF…";
      try { await window.devisKit.savePDF({}, { html: this.sheet(), name: `Synthèse annuelle ${this.y} RSG.pdf`, title: `Synthèse annuelle ${this.y}` }); }
      catch (e) { toast(e.message || "PDF impossible."); }
      finally { btn.disabled = false; btn.textContent = "Enregistrer l'année en PDF"; }
    },

    onClick(e, tab) {
      const t = e.target;
      const y = t.closest("[data-an-y]"); if (y) { this.y = String(+this.y + +y.dataset.anY); return tab.render(true); }
      const d = t.closest("[data-an-decl]"); if (d) { this.decl = d.dataset.anDecl; return tab.render(true); }
      const en = t.closest("[data-sy-enc]"); if (en) return S().toggleEnc(en.dataset.syEnc, tab);
      const op = t.closest("[data-an-open]"); if (op) { S().open = op.dataset.anOpen; S().scope = "tout"; tab.sub = "synthese"; window.scrollTo(0, 0); return tab.render(true); }
      const pb = t.closest("[data-an-pdf]"); if (pb) return this.pdf(pb);
      if (t.closest("[data-an-mail]")) { const P = window.pointageTab; if (!P?.pdfMail) return;
        return P.pdfMail({ html: this.sheet(), name: `Synthèse annuelle ${this.y} RSG.pdf`, title: `Synthèse annuelle ${this.y}`,
          what: `de la synthèse annuelle ${this.y}`, texts: { subject: `Synthèse annuelle ${this.y} – RSG` } }); }
    },
  };

  window.comptaAnnuel = A;
})();
