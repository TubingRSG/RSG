/* =====================================================================
   RSG — onglet « Fonctionnalités »
   Sous-onglet « Traçage triangle » : triangle rectangle (angle droit en bas à gauche).
     a = côté vertical (à gauche)      b = côté horizontal (en bas)      c = hypoténuse
     α = angle du coin de droite (entre b et c)     β = angle du coin du haut (entre a et c)
   Les cinq cases sont posées sur le dessin. Dès que deux valeurs sont remplies
   (dont au moins une longueur), les trois autres se calculent, le triangle se
   redessine à la bonne forme et les cases se déplacent avec lui.
   Aucune donnée enregistrée dans la base : seules les dernières valeurs sont
   gardées sur l'appareil, pour les retrouver en revenant.
   ===================================================================== */
"use strict";
(function () {
  const F = ["a", "b", "c", "al", "be"];
  const LBL = { a: "a", b: "b", c: "c", al: "α", be: "β" };
  const UNIT = { a: "mm", b: "mm", c: "mm", al: "°", be: "°" };
  const RAD = Math.PI / 180;
  const num = s => { const t = String(s ?? "").replace(/\s/g, "").replace(",", "."); if (t === "") return null; const v = parseFloat(t); return isFinite(v) ? v : NaN; };
  const fmt = (v, d) => { const r = Math.round(v * 10 ** d) / 10 ** d; return r.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }); };
  const mobile = () => matchMedia("(max-width: 760px)").matches;

  // deux valeurs connues -> les cinq (ou un message d'erreur)
  function solve(g) {
    const k = Object.keys(g);
    if (k.length < 2) return null;
    let { a, b, c, al, be } = g;
    if (al != null && be != null) return { err: "Avec deux angles, il manque une longueur pour connaître la taille." };
    for (const x of ["a", "b", "c"]) if (g[x] != null && !(g[x] > 0)) return { err: `${LBL[x]} doit être plus grand que 0.` };
    for (const x of ["al", "be"]) if (g[x] != null && !(g[x] > 0 && g[x] < 90)) return { err: `${LBL[x]} doit être entre 0 et 90°.` };
    if (be != null) al = 90 - be;
    if (a != null && b != null) { c = Math.hypot(a, b); al = Math.atan(a / b) / RAD; }
    else if (a != null && c != null) { if (c <= a) return { err: "L'hypoténuse c doit être plus grande que a." }; b = Math.sqrt(c * c - a * a); al = Math.asin(a / c) / RAD; }
    else if (b != null && c != null) { if (c <= b) return { err: "L'hypoténuse c doit être plus grande que b." }; a = Math.sqrt(c * c - b * b); al = Math.acos(b / c) / RAD; }
    else if (al != null) {
      const t = Math.tan(al * RAD), s = Math.sin(al * RAD), co = Math.cos(al * RAD);
      if (a != null) { b = a / t; c = a / s; }
      else if (b != null) { a = b * t; c = b / co; }
      else if (c != null) { a = c * s; b = c * co; }
    }
    return { a, b, c, al, be: 90 - al };
  }

  const tab = {
    id: "fonctions",
    title: "Fonction­nalités",
    collections: [],
    sub: "triangle",
    el: null, root: null,
    vals: { a: "", b: "", c: "", al: "", be: "" },   // ce qui est affiché dans les cases
    given: [],                                        // les deux cases remplies à la main (les plus récentes)
    res: null,

    mount(el) {
      this.el = el;
      try { const s = JSON.parse(localStorage.getItem("rsg-triangle") || "null"); if (s && !this.loaded) { this.vals = { ...this.vals, ...s.vals }; this.given = s.given || []; } } catch {}
      this.loaded = true;
      this.root = null;
      this.render();
    },
    save() { try { localStorage.setItem("rsg-triangle", JSON.stringify({ vals: this.vals, given: this.given })); } catch {} },

    render() {
      if (!this.el || current !== this) return;
      if (this.root && this.el.contains(this.root)) return this.layout();     // actualisation automatique : on ne touche pas aux cases
      this.el.innerHTML = `<div class="fn">
        <div class="cp-subtabs" role="tablist" aria-label="Fonctionnalités">
          <button role="tab" aria-selected="true" class="on" data-fsub="triangle">Traçage triangle</button>
        </div>
        <div class="fn-tri">
          <div class="fn-top">
            <p>Remplissez <b>deux valeurs</b> directement sur le triangle (dont au moins une longueur) : les autres se calculent.</p>
            <button class="btn" data-fclear>Effacer</button>
          </div>
          <div class="fn-stage" id="fnStage">
            <svg id="fnSvg" aria-hidden="true"></svg>
            ${F.map(f => `<label class="fn-box" data-box="${f}"><span class="l">${LBL[f]}</span><input data-fv="${f}" inputmode="decimal" autocomplete="off" aria-label="${f === "al" ? "Angle α" : f === "be" ? "Angle β" : "Côté " + f} (${UNIT[f]})"><span class="u">${UNIT[f]}</span></label>`).join("")}
          </div>
          <p class="fn-msg" id="fnMsg" role="status"></p>
          <p class="fn-legend">a : côté vertical · b : côté horizontal · c : hypoténuse · α : angle du coin de droite · β : angle du coin du haut · longueurs en mm, angles en degrés.</p>
        </div>
      </div>`;
      this.root = this.el.querySelector(".fn");
      if (!this.bound) {
        this.bound = true;
        this.el.addEventListener("input", e => { if (current === this && e.target.matches("[data-fv]")) this.onInput(e.target); });
        this.el.addEventListener("click", e => { if (current === this && e.target.closest("[data-fclear]")) this.clear(); });
        addEventListener("resize", () => { if (current === this) this.layout(); });
      }
      F.forEach(f => { this.root.querySelector(`[data-fv="${f}"]`).value = this.vals[f]; });
      this.compute(); this.layout();
    },

    onInput(i) {
      const f = i.dataset.fv; this.vals[f] = i.value;
      this.given = this.given.filter(x => x !== f);
      if (i.value.trim() !== "") this.given.push(f);
      if (this.given.length > 2) {                                  // on garde les deux dernières cases tapées
        const out = this.given.shift(); this.vals[out] = "";
      }
      this.compute(); this.layout(); this.save();
    },
    clear() { F.forEach(f => this.vals[f] = ""); this.given = []; this.compute(); this.layout(); this.save(); this.root.querySelector('[data-fv="a"]').focus(); },

    compute() {
      const g = {}; let bad = null;
      for (const f of this.given) { const v = num(this.vals[f]); if (v == null) continue; if (Number.isNaN(v)) bad = `Valeur de ${LBL[f]} incorrecte.`; else g[f] = v; }
      const r = bad ? { err: bad } : solve(g);
      this.res = r && !r.err ? r : null;
      // les cases calculées reçoivent le résultat, les cases tapées gardent la saisie
      for (const f of F) if (!this.given.includes(f)) this.vals[f] = this.res ? fmt(this.res[f], 2) : "";
      const msg = this.root?.querySelector("#fnMsg");
      if (msg) msg.textContent = r?.err || (this.given.length < 2 ? (this.given.length ? "Encore une valeur…" : "") : "");
      if (msg) msg.className = "fn-msg" + (r?.err ? " err" : "");
    },

    layout() {
      const st = this.root?.querySelector("#fnStage"); if (!st) return;
      const m = mobile(), W = st.clientWidth || 600, H = m ? 420 : 470;
      st.style.height = H + "px";
      const BW = m ? 96 : 134, BH = 40;                               // taille d'une case
      const L = BW + (m ? 10 : 22), R = BW + (m ? 12 : 30), T = m ? 70 : 64, B = m ? 70 : 64;
      // forme : résultat, sinon un triangle d'attente ; rapport limité pour que les cases restent lisibles
      let a = this.res?.a ?? 3, b = this.res?.b ?? 4;
      const ratio = Math.min(8, Math.max(1 / 8, a / b)); a = ratio; b = 1;
      const s = Math.min((W - L - R) / b, (H - T - B) / a);
      let A = a * s, Bw = b * s;
      A = Math.max(A, 26); Bw = Math.max(Bw, 26);
      const x0 = L + (W - L - R - Bw) / 2, y0 = T + (H - T - B + A) / 2;
      const P0 = [x0, y0], Pt = [x0, y0 - A], Pr = [x0 + Bw, y0];
      const len = Math.hypot(Bw, A), n = [A / len, -Bw / len], M = [(Pt[0] + Pr[0]) / 2, (Pt[1] + Pr[1]) / 2];
      const on = f => this.given.includes(f) ? "in" : this.res ? "out" : "";
      // arcs d'angle
      const arc = (P, from, to, r) => { const p1 = [P[0] + r * Math.cos(from), P[1] + r * Math.sin(from)], p2 = [P[0] + r * Math.cos(to), P[1] + r * Math.sin(to)];
        return `M${p1[0]},${p1[1]} A${r},${r} 0 0 ${to > from ? 1 : 0} ${p2[0]},${p2[1]}`; };
      const angR = Math.atan2(Pt[1] - Pr[1], Pt[0] - Pr[0]);          // direction de Pr vers Pt
      const angT = Math.atan2(Pr[1] - Pt[1], Pr[0] - Pt[0]);          // direction de Pt vers Pr
      const ra = Math.min(34, Bw * .35, A * .9), rb = Math.min(34, A * .35, Bw * .9), q = Math.min(16, A / 3, Bw / 3);
      this.root.querySelector("#fnSvg").innerHTML = `
        <polygon points="${P0} ${Pt} ${Pr}" class="fn-poly"/>
        <path d="M${x0 + q},${y0} V${y0 - q} H${x0}" class="fn-sq"/>
        <path d="${arc(Pr, Math.PI, angR + 2 * Math.PI, ra)}" class="fn-arc"/>
        <path d="${arc(Pt, Math.PI / 2, angT, rb)}" class="fn-arc"/>
        <line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - A}" class="fn-side ${on("a")}"/>
        <line x1="${x0}" y1="${y0}" x2="${x0 + Bw}" y2="${y0}" class="fn-side ${on("b")}"/>
        <line x1="${Pt[0]}" y1="${Pt[1]}" x2="${Pr[0]}" y2="${Pr[1]}" class="fn-side ${on("c")}"/>
        ${[P0, Pt, Pr].map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" class="fn-pt"/>`).join("")}`;
      // places possibles de chaque case, de la préférée à la moins bonne : la première libre est prise
      const t = d => [M[0] + n[0] * d, M[1] + n[1] * d];
      const along = (k, d) => [Pt[0] + (Pr[0] - Pt[0]) * k + n[0] * d, Pt[1] + (Pr[1] - Pt[1]) * k + n[1] * d];
      const cand = {
        a: [[x0 - 12 - BW / 2, y0 - A / 2]],
        b: [[x0 + Bw / 2, y0 + 34]],
        al: [[Pr[0] + 14 + BW / 2, Pr[1] - 22], [Pr[0] + 14 + BW / 2, Pr[1] + 24], [Pr[0], Pr[1] + 80], [Pr[0] + BW / 2, Pr[1] - 70]],
        be: [[Pt[0] + BW * .3, Pt[1] - 34], [Pt[0] + 14 + BW / 2, Pt[1] - 10], [Pt[0] - 12 - BW / 2, Pt[1] - 30], [Pt[0] + BW, Pt[1] - 60]],
        c: [t(BW / 2 + 16), t(BW / 2 + 40), along(.3, BW / 2 + 16), along(.7, BW / 2 + 16), t(BW / 2 + 70), along(.5, BW + 40)],
      };
      const box = ([x, y]) => { const l = Math.max(2, Math.min(W - BW - 2, x - BW / 2)), tp = Math.max(2, Math.min(H - BH - 2, y - BH / 2)); return { l, t: tp, r: l + BW, b: tp + BH }; };
      const hit = (u, v) => u.l < v.r + 4 && v.l < u.r + 4 && u.t < v.b + 4 && v.t < u.b + 4;
      const placed = {}, pos = {};
      for (const f of ["a", "b", "al", "be", "c"]) {
        let best = null;
        for (const c of cand[f]) { const r = box(c); if (!Object.values(placed).some(o => hit(r, o))) { best = r; break; } }
        placed[f] = best || box(cand[f][0]); pos[f] = placed[f];
      }
      for (const f of F) {
        const bx = this.root.querySelector(`[data-box="${f}"]`), i = bx.querySelector("input");
        bx.style.width = BW + "px";
        bx.style.left = pos[f].l + "px";
        bx.style.top = pos[f].t + "px";
        bx.className = "fn-box " + on(f);
        if (document.activeElement !== i && i.value !== this.vals[f]) i.value = this.vals[f];
      }
    },
  };

  window.fonctionsTab = tab;
})();
