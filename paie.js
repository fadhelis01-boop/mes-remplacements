/* Moteur de paie et de déclaration mensuelle (sans dépendance hors core.js, testable sous Node).
   Aucune donnée d'employeur ici : le barème vient d'un profil importé ou saisi, gardé sur l'appareil.
   Unité de calcul = un contrat × un mois TRAVAILLÉ. Le mois de paiement est calculé à part. */
(function (root) {
  "use strict";
  const C = typeof module !== "undefined" && module.exports ? require("./core.js") : root.Core;

  // Arrondi au centime, demi-centime vers le haut, sans erreur de virgule flottante
  const r2 = (x) => { const v = Number((Math.abs(Number(x) || 0) * 100).toPrecision(13)); return ((x < 0 ? -1 : 1) * Math.round(v)) / 100 || 0; };
  const ent = (x) => Math.floor((Number(x) || 0) + 1e-9); // sans minutes ni centimes
  const num = (x) => (Number.isFinite(Number(x)) && Number(x) > 0 ? Number(x) : 0);
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

  const VERSION = { du: "2000-01-01", point: 0, coef: 0, base: 151.67, sujetion: 0, smic: 0, revalo: 0, ptsDim: 0, nuit: 0, horaire: 0, dimEur: 0 };
  const PROFIL = { actif: false, nom: "", lieux: "", tous: false, cloture: 0, ifc: 0.1, cp: 0.1, tauxNet: 0.77, tauxImposable: 0.7985, pas: 0, versions: [{ ...VERSION }] };
  function normaliser(p) {
    p = p || {};
    const profil = { ...PROFIL, ...(p.profil || {}) };
    profil.versions = (Array.isArray(profil.versions) && profil.versions.length ? profil.versions : [VERSION])
      .map((v) => ({ ...VERSION, ...v })).sort((a, b) => a.du.localeCompare(b.du));
    return { profil, autres: { ifc: 0.1, cp: 0.1, ...(p.autres || {}) }, are: { aj: 0, sjr: 0, jours: 30, ...(p.are || {}), parMois: { ...((p.are || {}).parMois || {}) } },
      contrats: Array.isArray(p.contrats) ? p.contrats : [], declarations: p.declarations || {} };
  }

  // ---------------------------------------------------------------- mois et échéances
  const mois = (iso) => iso.slice(0, 7);
  function decaler(mk, k) { const [y, m] = mk.split("-").map(Number), n = y * 12 + m - 1 + k; return `${Math.floor(n / 12)}-${C.pad((n % 12) + 1)}`; }
  const premier = (mk) => `${mk}-01`;
  const dernier = (mk) => { const [y, m] = mk.split("-").map(Number); return `${mk}-${C.pad(C.daysInMonth(y, m))}`; };
  function echeances(mk) {
    const s = decaler(mk, 1);
    return { ouverture: `${mk}-${mk.endsWith("-02") ? "26" : "28"}`, cloture: `${s}-15`, justificatif: dernier(s), fin: dernier(mk) };
  }

  // ---------------------------------------------------------------- employeur et contrat
  function employeur(p, lieu) {
    const n = norm(lieu), f = p.profil;
    if (f.actif) {
      const noms = [f.nom, ...String(f.lieux || "").split(/[,;\n]/)].map(norm).filter(Boolean);
      if (f.tous || (n && noms.includes(n))) return { profil: true, cle: "profil", nom: f.nom || "Employeur" };
    }
    return { profil: false, cle: "l:" + n, nom: String(lieu || "").trim() || "(sans employeur)" };
  }
  const dansContrat = (c, iso) => iso >= c.du && (!c.au || iso <= c.au);
  function candidats(p, e) {
    const emp = employeur(p, e.lieu).cle;
    return p.contrats.filter((c) => dansContrat(c, e.date) && employeur(p, c.lieu).cle === emp);
  }
  function contratDe(p, e) {
    if (e.contratId) { const c = p.contrats.find((x) => x.id === e.contratId); if (c) return { contrat: c, choix: true }; }
    const l = candidats(p, e);
    return l.length === 1 ? { contrat: l[0] } : { contrat: null, ambigu: l.length > 1 };
  }
  const libelle = (c) => (c.numero ? `Contrat ${c.numero}` : "Contrat sans numéro");

  // ---------------------------------------------------------------- découpage à minuit
  // Les heures après minuit comptent au lendemain (mois, dimanche et jour férié compris).
  function segments(e, s) {
    const m = C.mesure(e, s);
    const seg = (date, h, nuit) => { const t = C.typeJour(date, s).type; return { date, h, nuit, dim: t === "Dimanche" || t === "Férié" ? h : 0 }; };
    if (!m.plage || m.plage.egal || m.plage.fin <= 1440 || !m.dur) return [seg(e.date, m.dur, m.nuit)];
    const { deb, fin } = m.plage, brut = fin - deb, ratio = m.dur / (brut / 60); // pause répartie au prorata
    const part = (a, b) => [((b - a) / 60) * ratio, (C.nuitMinutes(a, b, s) / 60) * ratio];
    return [[e.date, ...part(deb, 1440)], [C.addDays(e.date, 1), ...part(1440, fin)]].map((x) => seg(...x));
  }

  // ---------------------------------------------------------------- calcul d'un bulletin
  function versionPour(profil, iso) {
    const l = profil.versions.filter((v) => v.du <= iso);
    return l.length ? l[l.length - 1] : profil.versions[0];
  }
  function salaire(v, h, dim, nuit) {
    const simple = num(v.horaire) > 0; // salaire brut par heure, déduit d'un bulletin
    const base = r2(simple ? v.horaire * h : ((num(v.coef) * num(v.point)) / (num(v.base) || 151.67)) * h);
    const sujetion = simple ? 0 : r2(base * num(v.sujetion));
    const smic = simple ? 0 : Math.max(0, r2(r2(num(v.smic) * h) - base - sujetion));
    const dimanche = r2((num(v.ptsDim) * num(v.point) + num(v.dimEur)) * dim);
    const nuitE = r2(num(v.nuit) * nuit);
    const revalo = simple ? 0 : r2((num(v.revalo) / (num(v.base) || 151.67)) * h);
    return { base, sujetion, smic, dimanche, nuit: nuitE, revalo, salaire: r2(base + sujetion + smic + dimanche + nuitE + revalo) };
  }
  function completer(x, tIfc, tCp) {
    const ifc = r2(x.salaire * tIfc), cp = r2((x.salaire + ifc) * tCp);
    return { ...x, ifc, cp, brut: r2(x.salaire + ifc + cp), declarer: r2(x.salaire + cp) };
  }
  // SMIC horaire brut légal (métropole), daté. Le barème n'est jamais calculé en dessous.
  // Mettre à jour à chaque revalorisation officielle. Source : décret n° 2026-1082 du 25 novembre 2026.
  const SMIC_LEGAL = [{ du: "2026-12-01", h: 12.51 }];
  const smicLegal = (iso) => { let x = 0; for (const s of SMIC_LEGAL) if (s.du <= iso) x = s.h; return x; };
  // barème du jour, avec le SMIC légal s'il est plus élevé que celui du barème
  function baremeDu(profil, iso) {
    const v = versionPour(profil, iso), l = smicLegal(iso);
    return num(v.smic) > 0 && !(num(v.horaire) > 0) && l > num(v.smic) ? { ...v, smic: l, smicAuto: true } : v;
  }
  // parts : [{ date, h, dim, nuit }]
  function bulletin(profil, parts, avecIfc) {
    const groupes = new Map(), cles = new Map();
    for (const q of parts) {
      const b = baremeDu(profil, q.date), k = `${b.du}|${b.smic}`; if (!cles.has(k)) cles.set(k, b);
      const v = cles.get(k), g = groupes.get(v) || { h: 0, dim: 0, nuit: 0 };
      g.h += q.h; g.dim += q.dim; g.nuit += q.nuit; groupes.set(v, g);
    }
    const t = { base: 0, sujetion: 0, smic: 0, dimanche: 0, nuit: 0, revalo: 0, salaire: 0 };
    for (const [v, g] of groupes) { const x = salaire(v, g.h, g.dim, g.nuit); for (const k of Object.keys(t)) t[k] = r2(t[k] + x[k]); }
    return completer(t, avecIfc === false ? 0 : num(profil.ifc), num(profil.cp));
  }
  function net(profil, brut) {
    const avant = r2(brut * num(profil.tauxNet)), impot = r2(brut * num(profil.tauxImposable) * num(profil.pas));
    return { avant, impot, paye: r2(avant - impot) };
  }

  // Montants du reste de l'appli : ceux de l'onglet Paie, répartis au centime près entre les interventions.
  // r.montant = total brut, indemnités comprises ; r.declarer = part à déclarer ; r.source = « bulletin » ou « estimation ».
  function ajuster(state, calc) {
    const p = normaliser(state.paie), us = unites(state, calc.today, calc), R = calc.res;
    for (const r of Object.values(R)) if (r.e.statut === "Prévu") {
      const c = contratDe(p, r.e).contrat, emp = employeur(p, c ? c.lieu : r.e.lieu), ifc = c ? c.ifc !== false : true;
      const x = emp.profil ? bulletin(p.profil, segments(r.e, calc.settings), ifc) : completer({ salaire: r2(r.montant) }, ifc ? num(p.autres.ifc) : 0, num(p.autres.cp));
      r.montant = x.brut; r.declarer = x.declarer; r.source = "estimation";
    } else if (r.e.statut === "Effectué") { r.montant = 0; r.declarer = 0; r.source = "estimation"; r.us = []; }
    for (const u of us) {
      let poids = u.segs.map((g) => (u.emp.profil ? bulletin(p.profil, [g.q]).salaire : g.simple));
      if (!poids.some((x) => x > 0)) poids = u.segs.map((g) => g.q.h);
      const total = poids.reduce((t, x) => t + x, 0);
      const part = u.reel ? Math.min(1, u.heures ? u.h / u.heures : 0) : 1; // bulletin plus large que les saisies
      for (const [k, v] of [["montant", u.brut], ["declarer", u.declarer]]) {
        let cumul = 0, avant = 0;
        u.segs.forEach((g, i) => {
          cumul += poids[i];
          const ici = total ? r2((v * part * cumul) / total) : 0;
          g[k] = r2(ici - avant); avant = ici;
          R[g.id][k] = r2(R[g.id][k] + g[k]);
        });
      }
      for (const g of u.segs) { R[g.id].us.push(u); if (u.reel) R[g.id].source = "bulletin"; }
    }
    for (const x of us.couverts) { R[x.id].couvert = true; R[x.id].source = "bulletin"; if (x.paye) R[x.id].payeBulletin = true; }
    for (const r of Object.values(R)) {
      if (r.us && r.us.length && r.us.every((u) => u.reel && num(u.reel.netPaye))) r.payeBulletin = true;
      if (r.payeBulletin) r.alertes = r.alertes.filter((a) => !a.startsWith("Non payé depuis"));
      r.total = r2(r.montant + r.frais);
    }
    calc.unites = us;
    return calc;
  }

  // Totaux d'un mois (« 2030-04 ») ou d'une année (« 2030- »), identiques à l'onglet Paie.
  // calc doit être passé par ajuster().
  function totaux(state, calc, prefixe) {
    const p = normaliser(state.paie), vide = () => ({ heures: 0, jours: 0, brut: 0, declarer: 0, frais: 0, total: 0, paye: 0, reste: 0, provisoire: false, estime: false });
    const t = vide(), emps = new Map();
    const pour = (emp) => { if (!emps.has(emp.cle)) emps.set(emp.cle, { lieu: emp.nom, ...vide() }); return emps.get(emp.cle); };
    for (const u of calc.unites) {
      if (!u.mois.startsWith(prefixe)) continue;
      const bloque = u.alertes.some((a) => a.bloquant);
      if (bloque) t.provisoire = true;
      if (!u.active) continue;
      const tousPayes = u.segs.length > 0 && u.segs.every((g) => calc.res[g.id].e.paye);
      const paye = (u.reel && num(u.reel.netPaye)) || tousPayes ? u.brut : u.segs.reduce((x, g) => x + (calc.res[g.id].e.paye ? g.montant : 0), 0);
      for (const x of [t, pour(u.emp)]) {
        x.heures += u.heures; x.brut += u.brut; x.declarer += u.declarer; x.paye += paye;
        if (u.estime) x.estime = true;
        if (bloque) x.provisoire = true;
      }
    }
    for (const r of Object.values(calc.res)) {
      const e = r.e;
      if (!e.date.startsWith(prefixe) || e.statut === "Prévu") continue;
      if (!r.frais && !r.jours) continue;
      const c = contratDe(p, e).contrat;
      for (const x of [t, pour(employeur(p, c ? c.lieu : e.lieu))]) {
        x.jours += r.jours; x.frais += r.frais;
        if (e.paye) x.paye += r.frais;
      }
    }
    if (calc.unites.couverts.some((x) => x.date.startsWith(prefixe))) t.provisoire = true;
    const fin = (x) => { x.total = x.brut + x.frais; x.reste = x.total - x.paye; for (const k of Object.keys(x)) if (typeof x[k] === "number") x[k] = r2(x[k]); return x; };
    return { ...fin(t), employeurs: [...emps.values()].map(fin).sort((a, b) => b.total - a.total) };
  }

  // ---------------------------------------------------------------- unités contrat × mois
  function unites(state, today, dejaCalcule) {
    const p = normaliser(state.paie), s = { ...C.DEFAULT_SETTINGS, ...(state.settings || {}) };
    today = today || C.todayIso();
    const calc = dejaCalcule || C.calculer(state, today), map = new Map(), couverts = [];
    const unite = (c, emp, mk) => {
      const id = c ? c.id : emp.cle, key = `${id}|${mk}`;
      if (!map.has(key)) map.set(key, { key, id, mois: mk, contrat: c, emp, parts: [], h: 0, prevues: 0, simple: 0, segs: [], dates: [], prevDates: [], sansMontant: 0,
        sansHeures: 0, ambigus: 0, horsContrat: 0, pauseMinuit: 0, tauxIgnore: 0, alertes: [] });
      return map.get(key);
    };
    for (const r of Object.values(calc.res)) {
      const e = r.e;
      if (e.statut !== "Effectué" && e.statut !== "Prévu") continue;
      const emp = employeur(p, e.lieu), f = contratDe(p, e), segs = segments(e, s);
      const total = segs.reduce((t, x) => t + x.h, 0);
      const coupe = segs.length > 1 && Number(e.pause) > 0 && (mois(segs[0].date) !== mois(segs[1].date) || !!segs[0].dim !== !!segs[1].dim);
      const cand = f.ambigu ? candidats(p, e) : [];
      segs.forEach((q, i) => {
        // plusieurs contrats possibles, tous avec leur bulletin : ces heures y sont déjà
        if (cand.length && cand.every((c) => c.reels && c.reels[mois(q.date)])) { couverts.push({ id: e.id, date: q.date, h: q.h, paye: cand.every((c) => num(c.reels[mois(q.date)].netPaye)) }); return; }
        const u = unite(f.contrat, f.contrat ? employeur(p, f.contrat.lieu) : emp, mois(q.date));
        if (e.statut === "Prévu") { u.prevues += q.h; u.prevDates.push(q.date); return; }
        u.parts.push(q); u.h += q.h; u.dates.push(q.date);
        const simple = total ? (r.montant * q.h) / total : r.montant;
        u.simple += simple; u.segs.push({ id: e.id, q, simple });
        if (i === 0) {
          if (!total) u.sansHeures++;
          if (!u.emp.profil && total && !(r.montant > 0)) u.sansMontant++;
          if (f.ambigu) u.ambigus++;
          if (f.choix && !dansContrat(f.contrat, e.date)) u.horsContrat++;
          if (emp.profil && Number(e.taux) > 0) u.tauxIgnore++;
        }
        if (coupe) u.pauseMinuit = 1;
      });
    }
    // contrats connus, même sans saisie par jour
    for (const c of p.contrats) {
      const emp = employeur(p, c.lieu);
      for (const mk of Object.keys(c.reels || {})) unite(c, emp, mk);
      if (c.du > today) continue;
      const fin = mois(c.au && c.au < today ? c.au : today);
      for (let mk = mois(c.du), n = 0; mk <= fin && n < 60; mk = decaler(mk, 1), n++) unite(c, emp, mk);
    }
    const out = [];
    for (const u of map.values()) {
      const c = u.contrat, prof = p.profil, A = (t, bloquant) => u.alertes.push({ t, bloquant: !!bloquant });
      const avecIfc = c ? c.ifc !== false : true;
      u.h = r2(u.h); u.prevues = r2(u.prevues);
      u.nuit = r2(u.parts.reduce((t, x) => t + x.nuit, 0));
      u.hDim = r2(u.parts.reduce((t, x) => t + x.dim, 0));
      u.est = u.emp.profil ? bulletin(prof, u.parts, avecIfc) : completer({ salaire: r2(u.simple) }, avecIfc ? num(p.autres.ifc) : 0, num(p.autres.cp));
      u.reel = c && c.reels ? c.reels[u.mois] || null : null;
      if (u.reel) {
        const x = u.reel;
        u.heures = num(x.heures); u.brut = r2(x.brut); u.ifc = r2(x.ifc); u.cp = r2(x.cp); u.declarer = r2(u.brut - u.ifc);
        u.salaire = r2(u.brut - u.ifc - u.cp);
      } else { u.heures = u.h; u.brut = u.est.brut; u.ifc = u.est.ifc; u.cp = u.est.cp; u.declarer = u.est.declarer; u.salaire = u.est.salaire; }
      u.estime = !u.reel;
      const n = net(prof, u.brut);
      u.netAvant = u.reel && num(u.reel.netAvant) ? r2(u.reel.netAvant) : u.emp.profil ? n.avant : null;
      u.netPaye = u.reel && num(u.reel.netPaye) ? r2(u.reel.netPaye) : u.emp.profil ? n.paye : null;
      u.netReel = !!(u.reel && num(u.reel.netPaye));
      // période à saisir : contrat limité au mois, élargi aux heures faites après minuit
      const ds = (u.dates.length ? u.dates : u.prevDates).slice().sort();
      if (c) {
        u.du = c.du > premier(u.mois) ? c.du : premier(u.mois);
        u.au = c.au && c.au < dernier(u.mois) ? c.au : dernier(u.mois);
        if (u.du > dernier(u.mois) || u.au < premier(u.mois)) { u.du = ds[0] || premier(u.mois); u.au = ds[ds.length - 1] || u.du; }
        else if (ds.length) { if (ds[0] < u.du) u.du = ds[0]; if (ds[ds.length - 1] > u.au) u.au = ds[ds.length - 1]; }
      } else { u.du = ds[0]; u.au = ds[ds.length - 1]; }
      u.active = !!(u.dates.length || u.reel);
      u.multi = !!(c && (!c.au || mois(c.du) !== mois(c.au)));
      u.nom = u.emp.nom; u.titre = c ? libelle(c) : "Sans contrat";
      const pm = moisPaiement(p, u);
      u.paiement = pm.mois; u.paieAConfirmer = !pm.sur && u.active;
      if (u.paieAConfirmer) A("Contrat long : le mois de paie est à confirmer avec la paie.");

      // ---- contrôles
      if (u.sansHeures) A(`${u.sansHeures} intervention(s) sans nombre d'heures : complétez-les, elles comptent 0 h.`, !u.reel);
      if (u.ambigus) A(`${u.ambigus} intervention(s) pendant plusieurs contrats : choisissez le bon dans « Plus de détails ».`, true);
      else if (!c && u.dates.length) A("Aucun contrat rattaché : ajoutez-le pour avoir les bonnes dates et une ligne par contrat.", true);
      if (u.horsContrat) A(`${u.horsContrat} intervention(s) hors des dates du contrat choisi.`, true);
      if (c && !u.active && !u.prevues) A("Contrat sans heures ni bulletin ce mois-ci : complétez-le, ou n'en tenez pas compte si vous n'avez pas travaillé.", true);
      if (!u.reel && u.declarer && u.sansMontant) A(`${u.sansMontant} intervention(s) sans taux horaire : leur montant n'est pas compté.`, true);
      if (!u.reel && u.emp.profil && u.declarer && u.parts.some((x) => x.h > 0 && !(salaire(baremeDu(prof, x.date), 1, 0, 0).salaire > 0))) A("Barème incomplet pour une partie des heures : complétez-le dans Réglages.", true);
      if (u.active && !u.declarer) A("Montant nul : complétez le barème, le taux horaire ou le bulletin.", true);
      if (u.reel && !u.heures) A("Le bulletin n'indique aucune heure : complétez-le.", true);
      if (u.active && u.heures > 0 && u.heures < 1) A("Moins d'une heure : le formulaire n'accepte pas les minutes. Demandez à France Travail quoi saisir.");
      if (u.reel && u.dates.length && Math.abs(u.heures - u.h) > 0.01) A(`Heures différentes : ${C.fmtNb(u.heures)} h sur le bulletin, ${C.fmtNb(u.h)} h dans vos saisies. Vérifiez votre planning avec la paie.`, true);
      if (u.reel && u.emp.profil && u.dates.length && Math.abs(u.heures - u.h) <= 0.01 && Math.abs(u.brut - u.est.brut) >= 1) A(`Le bulletin et l'estimation ont ${C.fmtEur(Math.abs(u.brut - u.est.brut))} d'écart brut. Vérifiez les dimanches, les fériés et le barème.`);
      if (u.estime && u.active) {
        if (u.multi) A("Contrat sur plusieurs mois : demandez à la paie les heures, le brut et les congés payés de chaque mois.");
        if (u.pauseMinuit) A("Pause pendant une nuit : elle est répartie avant et après minuit au prorata. Vérifiez l'heure réelle.");
        if (u.emp.profil) {
          if (u.tauxIgnore) A("Le taux spécifique saisi est ignoré : le barème de l'employeur s'applique.");
          if (u.nuit > 0 && u.parts.some((x) => x.nuit > 0 && !num(versionPour(prof, x.date).nuit))) A(`${C.fmtH(u.nuit)} de nuit : aucune majoration n'est réglée. Vérifiez avec la paie.`);
          if (u.parts.some((x) => x.date.endsWith("-05-01") && x.h > 0)) A("1er mai : la règle légale n'est pas calculée. Demandez le montant à la paie.");
          const v = u.parts.length ? versionPour(prof, u.parts[0].date) : null;
          if (v && u.parts.some((x) => x.date < prof.versions[0].du)) A(`Travail antérieur au premier barème (${C.dateCourte(prof.versions[0].du)}) : vérifiez les valeurs de l'époque.`);
          if (u.parts.some((x) => baremeDu(prof, x.date).smicAuto)) A(`SMIC légal de ${C.fmtEur(smicLegal(u.parts[u.parts.length - 1].date))} de l'heure appliqué automatiquement : votre barème indique un SMIC plus bas.`);
          if (v && u.mois.slice(0, 4) > v.du.slice(0, 4)) A(`Barème de ${v.du.slice(0, 4)} utilisé en ${u.mois.slice(0, 4)} : vérifiez le SMIC, le point et le coefficient.`);
        } else A("Autre employeur : estimation avec votre taux, plus les indemnités réglées. Vérifiez avec son bulletin.");
      }
      out.push(u);
    }
    // même travail compté sous deux employeurs ?
    for (const u of out) if (!u.contrat && u.dates.length) {
      const c = p.contrats.find((x) => employeur(p, x.lieu).cle !== u.emp.cle && u.dates.some((d) => dansContrat(x, d)));
      if (c) u.alertes.push({ t: `Saisie à « ${u.nom} » pendant un contrat chez ${employeur(p, c.lieu).nom}. Si c'est le même employeur, ajoutez ce lieu au profil pour éviter un double comptage.`, bloquant: true });
    }
    out.sort((a, b) => (a.du || "").localeCompare(b.du || "") || a.titre.localeCompare(b.titre));
    out.couverts = couverts;
    return out;
  }

  // Contrat sur plusieurs mois : on part du dernier jour travaillé, mais le mois de paie reste à confirmer
  function moisPaiement(p, u) {
    const c = u.contrat, bon = (x) => /^\d{4}-\d{2}$/.test(x || "");
    if (c && c.paiements && bon(c.paiements[u.mois])) return { mois: c.paiements[u.mois], sur: true };
    if (c && bon(c.paiement) && (!u.multi || (c.au && mois(c.au) === u.mois))) return { mois: c.paiement, sur: true };
    const j = num(p.profil.cloture), fin = u.multi && u.dates.length ? u.dates.slice().sort().pop() : u.au;
    const suivant = u.emp.profil && j && fin && Number(fin.slice(8)) > j && mois(fin) === u.mois;
    return { mois: suivant ? decaler(u.mois, 1) : u.mois, sur: !u.multi };
  }

  // ---------------------------------------------------------------- mois à déclarer
  const ligne = (u) => ({ key: u.key, nom: u.nom, titre: u.titre, du: u.du, au: u.au, h: ent(u.heures), brut: ent(u.declarer), estime: u.estime });
  const somme = (l, f) => r2(l.reduce((t, x) => t + (f(x) || 0), 0));

  function bilan(state, mk, today, dejaUnites) {
    today = today || C.todayIso();
    const p = normaliser(state.paie), toutes = dejaUnites || unites(state, today);
    const duMois = toutes.filter((u) => u.mois === mk), actives = duMois.filter((u) => u.active);
    const payees = toutes.filter((u) => u.paiement === mk && u.active);
    const ech = echeances(mk), lignes = actives.map(ligne), alertes = [], A = (t, bloquant, code) => alertes.push({ t, bloquant: !!bloquant, code });
    const prevues = somme(duMois, (u) => u.prevues);
    if (today <= ech.fin) A("Le mois n'est pas terminé. Gardez l'actualisation en brouillon si vous pouvez encore travailler.", true, "mois");
    if (duMois.some((u) => u.prevDates.length)) A(today > ech.fin
      ? "Des interventions de ce mois sont encore « Prévu » : passez-les en « Effectué » ou « Annulé ». Elles ne sont pas comptées."
      : `${C.fmtH(prevues)} encore prévues, non comptées. Complétez-les avant de valider.`, true);
    const couv = toutes.couverts.filter((x) => mois(x.date) === mk);
    if (couv.length) A(`${C.fmtH(somme(couv, (x) => x.h))} saisies pendant plusieurs contrats (${[...new Set(couv.map((x) => C.dateCourte(x.date)))].join(", ")}) : non ajoutées, car les bulletins existent déjà. Choisissez le contrat de ces interventions.`, true);
    // contrats d'un même employeur qui se chevauchent
    for (let i = 0; i < actives.length; i++) for (let j = i + 1; j < actives.length; j++) {
      const a = actives[i], b = actives[j];
      if (a.contrat && b.contrat && a.emp.cle === b.emp.cle && a.du <= b.au && b.du <= a.au)
        A(`${a.titre} et ${b.titre} se chevauchent : vérifiez que les mêmes heures ne sont pas comptées deux fois.`);
    }
    // heures au-delà de la durée de référence, par semaine, pour l'employeur du profil
    const s = { ...C.DEFAULT_SETTINGS, ...(state.settings || {}) }, sem = {};
    for (const u of toutes) if (u.emp.profil) for (const q of u.parts) { const l = C.mondayOf(q.date); sem[l] = (sem[l] || 0) + q.h; }
    for (const [l, h] of Object.entries(sem)) if (h > num(s.refHebdo) + 1e-6 && l <= ech.fin && C.addDays(l, 6) >= premier(mk))
      A(`Semaine du ${C.dateCourte(l)} : ${C.fmtH(h)}. Les heures supplémentaires ne sont pas majorées ici, vérifiez avec la paie.`);

    const total = { heures: somme(actives, (u) => u.heures), hSaisies: lignes.reduce((t, l) => t + l.h, 0),
      declarer: somme(actives, (u) => u.declarer), saisi: lignes.reduce((t, l) => t + l.brut, 0),
      salaire: somme(actives, (u) => u.salaire), ifc: somme(actives, (u) => u.ifc), cp: somme(actives, (u) => u.cp), brut: somme(actives, (u) => u.brut),
      netAvant: somme(actives, (u) => u.netAvant), netPaye: somme(actives, (u) => u.netPaye), netPartiel: actives.some((u) => u.netPaye == null), prevues };
    const paye = { brut: somme(payees, (u) => u.brut), netAvant: somme(payees, (u) => u.netAvant), netPaye: somme(payees, (u) => u.netPaye),
      partiel: payees.some((u) => u.netPaye == null), aConfirmer: payees.some((u) => u.paieAConfirmer), provisoire: payees.some((u) => u.alertes.some((a) => a.bloquant)), estime: payees.some((u) => !u.netReel) };
    const decl = p.declarations[mk] || null, ecarts = decl ? comparer(decl.lignes, lignes) : [];
    const phase = today < ech.ouverture ? "avant" : today <= ech.cloture ? "ouverte" : "close";
    if (decl && decl.date <= ech.fin) A(`Déclaré le ${C.dateCourte(decl.date)}, avant la fin du mois : vérifiez tout travail fait ensuite.`);
    const aJustifier = decl ? actives.filter((u) => !(u.reel && u.reel.transmis)) : [];
    // « pret » : mois terminé, au moins une activité et aucun point bloquant. Sinon, aucun total n'est présenté comme à recopier.
    const points = [...alertes.filter((a) => a.bloquant && a.code !== "mois"), ...duMois.flatMap((u) => u.alertes.filter((a) => a.bloquant))];
    const etat = today <= ech.fin ? "encours" : points.length ? "incomplet" : !actives.length ? "vide" : "pret";
    const aVerifier = [...alertes, ...actives.flatMap((u) => u.alertes)].filter((a) => !a.bloquant).length;
    // ARE : seulement pour un mois terminé et complet. Un mois sans travail doit être confirmé par une déclaration vide.
    const ctl = controleAre(p.are), sansActivite = etat === "vide" && decl && !decl.lignes.length;
    const areEtat = !num(p.are.aj) ? "absente" : ctl.erreur ? "invalide" : etat === "encours" || etat === "incomplet" ? etat : etat === "vide" && !sansActivite ? "vide" : "ok";
    return { mk, ech, phase, etat, pret: etat === "pret", points, aVerifier, unites: actives, vides: duMois.filter((u) => !u.active), lignes, total, payees, paye, alertes, decl, ecarts, aJustifier,
      bloquants: points.length + (etat === "encours" ? 1 : 0), areEtat, areControle: ctl,
      are: areEtat === "ok" ? are(total.saisi, areDuMois(p, mk)) : null, areJours: areDuMois(p, mk).jours,
      // si la déclaration ne correspond plus aux données : résultat actuel et résultat après correction
      areDeclaree: areEtat === "ok" && decl && ecarts.length ? { brut: decl.lignes.reduce((x, l) => x + num(l.brut), 0), ...are(decl.lignes.reduce((x, l) => x + num(l.brut), 0), areDuMois(p, mk)) } : null };
  }

  // Écarts entre ce qui a été déclaré et ce qui est connu aujourd'hui
  function comparer(avant, maintenant) {
    const reste = maintenant.slice(), out = [], prendre = (f) => { const i = reste.findIndex(f); return i < 0 ? null : reste.splice(i, 1)[0]; };
    const seuls = [];
    for (const a of avant) { const b = prendre((x) => x.key === a.key); if (!b) { seuls.push(a); continue; }
      if (a.h !== b.h || a.brut !== b.brut || a.du !== b.du || a.au !== b.au) out.push({ type: "modifié", avant: a, apres: b }); }
    for (const a of seuls) { // contrat rattaché après coup : même période, mêmes chiffres
      if (!prendre((x) => x.du === a.du && x.au === a.au && x.h === a.h && x.brut === a.brut)) out.push({ type: "en trop", avant: a });
    }
    for (const b of reste) out.push({ type: "manquant", apres: b });
    return out;
  }

  // ---------------------------------------------------------------- ARE (formule Unédic)
  // Garde-fous de l'appli (et non des plafonds officiels) : ils repèrent surtout un montant mensuel saisi pour un jour.
  const ARE_MAX = 400, ARE_CONFIRMER = 120, SJR_MAX = 700;
  function controleAre(x) {
    const aj = num(x && x.aj), sjr = num(x && x.sjr), nb = (v) => C.fmtEur(v);
    if (aj > ARE_MAX) return { erreur: `${nb(aj)} par jour est trop élevé. Vous avez peut-être saisi le montant du mois : cherchez l'allocation journalière sur votre notification de droits.`, alerte: null };
    if (sjr > SJR_MAX) return { erreur: `Un SJR de ${nb(sjr)} par jour est trop élevé. Vous avez peut-être saisi un salaire mensuel : cherchez le salaire journalier de référence.`, alerte: null };
    if (aj && sjr && aj > sjr) return { erreur: "L'ARE d'un jour ne peut pas dépasser le SJR. Les deux montants sont peut-être inversés.", alerte: null };
    if (aj && sjr && (aj < sjr * 0.35 || aj > sjr * 0.8)) return { erreur: null, alerte: "L'écart entre l'ARE et le SJR est inhabituel. Vérifiez les deux montants sur votre notification de droits." };
    return { erreur: null, alerte: null };
  }
  function areDuMois(p, mk) {
    const v = p.are.parMois[mk];
    return { ...p.are, jours: v == null || v === "" ? num(p.are.jours) || 30 : num(v) };
  }
  function are(brut, x) {
    const aj = num(x.aj), jours = x.jours == null ? 30 : num(x.jours), sjr = num(x.sjr);
    if (!aj) return null;
    let j = Math.max(0, Math.min(jours, Math.round((aj * jours - 0.7 * brut) / aj))), plafonne = false;
    const plafond = sjr ? r2(sjr * 30.42) : null;
    if (plafond != null && j * aj + brut > plafond + 0.005) { j = Math.max(0, Math.min(j, Math.floor((plafond - brut) / aj + 1e-9))); plafonne = true; }
    return { jours: j, montant: r2(j * aj), avance: r2(j * aj * 0.8), deduction: r2(0.7 * brut), plafond, plafonne };
  }

  function texte(b) {
    const [y, m] = b.mk.split("-").map(Number);
    return [`France Travail, ${C.MOIS[m - 1]} ${y}`, ...b.lignes.map((l) =>
      `${l.nom}, ${l.titre.toLowerCase()} : du ${C.dateCourte(l.du)} au ${C.dateCourte(l.au)}, ${l.h} h, ${l.brut} € brut${l.estime ? " (estimé)" : ""}`),
    `Total de contrôle : ${b.total.hSaisies} h, ${b.total.saisi} €`].join("\n");
  }

  // ---------------------------------------------------------------- estimation du travail prévu
  // Les remplacements « Prévus » comptés comme s'ils étaient faits. Ne sert jamais pour la déclaration.
  function prevision(state, today) {
    today = today || C.todayIso();
    const ids = new Set(), incertains = new Set();
    const entries = (state.entries || []).map((e) => {
      if (e.statut !== "Prévu") return e;
      ids.add(e.id); if (e.aConfirmer) incertains.add(e.id);
      return { ...e, statut: "Effectué" };
    });
    if (!ids.size) return [];
    const us = unites({ ...state, entries }, today);
    return us.filter((u) => u.segs.some((g) => ids.has(g.id))).map((u) => {
      const hp = r2(u.segs.filter((g) => ids.has(g.id)).reduce((t, g) => t + g.q.h, 0));
      return { key: u.key, contrat: u.contrat, nom: u.nom, titre: u.titre, mois: u.mois, du: u.du, au: u.au, heures: u.heures, heuresPrevues: hp,
        incertaines: r2(u.segs.filter((g) => incertains.has(g.id)).reduce((t, g) => t + g.q.h, 0)), brut: u.brut, declarer: u.declarer, netAvant: u.netAvant,
        netPaye: u.netPaye, paiement: u.paiement, paieAConfirmer: !!u.paieAConfirmer || !!u.multi, reel: !!u.reel, profil: !!u.emp.profil, sansHeures: u.sansHeures,
        alertes: u.alertes.filter((a) => !/mois de paie est à confirmer|plusieurs mois : demandez/.test(a.t)) };
    });
  }
  // Tout ce qu'un contrat devrait rapporter : bulletins reçus, travail fait et travail prévu
  function totalContrat(state, id, today) {
    const sur = unites(state, today).filter((u) => u.contrat && u.contrat.id === id && u.active), pr = prevision(state, today).filter((u) => u.contrat && u.contrat.id === id);
    const mois = new Map(); for (const u of sur) mois.set(u.mois, { ...u, prevu: false }); for (const u of pr) mois.set(u.mois, { ...u, prevu: true }); // le prévu complète le mois
    const l = [...mois.values()], somme = (k) => r2(l.reduce((t, u) => t + (u[k] || 0), 0));
    return { mois: l, heures: somme("heures"), brut: somme("brut"), declarer: somme("declarer"), netPaye: l.every((u) => u.netPaye != null) ? somme("netPaye") : null,
      prevu: l.some((u) => u.prevu), reel: l.length > 0 && l.every((u) => u.reel), incertain: l.some((u) => u.incertaines > 0) };
  }

  // ---------------------------------------------------------------- limites des réglages
  // min / max : valeur refusée en dehors. bas / haut : valeur inhabituelle, à confirmer (0 = non utilisé).
  // Pourcentages exprimés comme à l'écran (10 = 10 %). Ce sont des garde-fous, pas des règles légales.
  const IND = { max: 25, haut: 15 }, MAJ = { max: 300, haut: 100 };
  const LIMITES = {
    "v.point": { max: 50, haut: 15 }, "v.coef": { max: 3000, haut: 1500 }, "v.smic": { max: 50, bas: 8, haut: 25 }, "v.base": { min: 1, max: 220, bas: 100, haut: 170 },
    "v.sujetion": { max: 50, haut: 25 }, "v.revalo": { max: 2000, haut: 600 }, "v.ptsDim": { max: 20, haut: 6 }, "v.nuit": { max: 50, haut: 15 },
    "v.horaire": { max: 200, bas: 8, haut: 60 }, "v.dimEur": { max: 100, haut: 30 },
    "profil.cloture": { max: 31, entier: true }, "profil.ifc": IND, "profil.cp": IND, "autres.ifc": IND, "autres.cp": IND, "profil.pas": { max: 50, haut: 25 },
    "profil.tauxNet": { min: 50, max: 100, bas: 70, haut: 85 }, "profil.tauxImposable": { min: 50, max: 105, bas: 72, haut: 90 },
    "are.jours": { min: 1, max: 31, entier: true },
    "s.taux": { max: 200, bas: 8, haut: 60 }, "s.forfait": { max: 2000, haut: 600 }, "s.majSam": MAJ, "s.majDim": MAJ, "s.majFer": MAJ, "s.majNuit": MAJ,
    "s.ik": { max: 3, haut: 1 }, "s.seuilJour": { max: 24 }, "s.maxJour": { min: 1, max: 24 }, "s.refHebdo": { min: 1, max: 60 }, "s.maxHebdo": { min: 1, max: 100 }, "s.delaiPaie": { max: 365, entier: true },
  };
  function controleValeur(champ, v) {
    const l = LIMITES[champ.replace(/^v\.[\d-]+\./, "v.")] || {}, min = l.min || 0, nb = C.fmtNb;
    if (!Number.isFinite(v)) return { erreur: "Ce nombre est illisible. Exemple : 12,50.", alerte: null };
    if (v < min || (l.max != null && v > l.max)) return { erreur: `${nb(v)} n'est pas possible ici. Indiquez un nombre entre ${nb(min)} et ${nb(l.max)}.`, alerte: null };
    if (l.entier && !Number.isInteger(v)) return { erreur: "Indiquez un nombre entier, sans virgule.", alerte: null };
    if (v && ((l.bas != null && v < l.bas) || (l.haut != null && v > l.haut))) return { erreur: null, alerte: `${nb(v)} est inhabituel : ce nombre est le plus souvent ${l.bas != null ? `entre ${nb(l.bas)} et ${nb(l.haut)}` : `inférieur ou égal à ${nb(l.haut)}`}.` };
    return { erreur: null, alerte: null };
  }
  // Exemple de 10 h ordinaires, pour montrer l'effet d'un réglage
  function exemple(state, today) {
    const p = normaliser(state.paie), s = { ...C.DEFAULT_SETTINGS, ...(state.settings || {}) };
    if (!p.profil.actif) return { brut: completer({ salaire: r2(num(s.taux) * 10) }, num(p.autres.ifc), num(p.autres.cp)).brut, net: null };
    const b = bulletin(p.profil, [{ date: today || C.todayIso(), h: 10, dim: 0, nuit: 0 }]);
    return { brut: b.brut, declarer: b.declarer, net: net(p.profil, b.brut).paye };
  }

  // ---------------------------------------------------------------- profil créé à partir d'un bulletin
  function profilDepuisBulletin(x) {
    const m = erreursReel(x), A = (k, t) => m.push({ k, t });
    if (!String(x.nom || "").trim()) A("nom", "Indiquez l'employeur.");
    if (!C.isIso(x.du)) A("du", "Indiquez le premier jour du contrat.");
    if (!C.isIso(x.au)) A("au", "Indiquez le dernier jour du contrat.");
    else if (C.isIso(x.du) && x.au < x.du) A("au", "La date de fin est avant la date de début.");
    for (const k of ["hDim", "eDim"]) if (x[k] !== "" && x[k] != null && !(Number(x[k]) >= 0)) A(k, "Nombre illisible. Exemple : 7,50.");
    if (m.length) return { erreurs: m };
    const salaire = r2(x.brut - x.ifc - x.cp), hDim = num(x.hDim), eDim = num(x.eDim);
    if (hDim > x.heures) A("hDim", "Ces heures ne peuvent pas dépasser les heures payées.");
    if (hDim && !eDim) A("eDim", "Indiquez le supplément payé pour ces heures.");
    if (eDim && !hDim) A("hDim", "Indiquez le nombre d'heures de dimanche ou de jour férié.");
    if (eDim >= salaire) A("eDim", "Ce supplément est trop élevé par rapport au salaire.");
    const horaire = (salaire - eDim) / x.heures, tIfc = x.ifc / salaire, tCp = x.cp / (salaire + x.ifc);
    if (!m.length && (horaire < 5 || horaire > 200)) A("heures", `Cela donne ${C.fmtNb(horaire, 2)} € par heure. Vérifiez les heures payées et le total brut.`);
    if (tIfc > 0.2) A("ifc", "Cette prime est trop élevée par rapport au salaire. Vérifiez le montant.");
    if (tCp > 0.25) A("cp", "Les congés payés sont trop élevés par rapport au salaire. Vérifiez le montant.");
    const av = num(x.netAvant), np = num(x.netPaye), tauxNet = av ? Math.round((av / x.brut) * 1e4) / 1e4 : 0.77;
    if (av && tauxNet < 0.5) A("netAvant", "Ce montant est trop faible par rapport au total brut.");
    if (m.length) return { erreurs: m };
    const taux = (t) => (Math.abs(t - 0.1) < 0.002 ? 0.1 : Math.round(t * 1e4) / 1e4);
    // net imposable = net avant impôt + part de CSG-CRDS non déductible (environ 2,85 % du brut)
    const tauxImposable = Math.round((tauxNet + 0.0285) * 1e4) / 1e4;
    const pas = av && np ? Math.min(0.5, Math.round(((av - np) / (x.brut * tauxImposable)) * 1e3) / 1e3) : 0;
    const profil = { ...PROFIL, actif: true, nom: String(x.nom).trim(), ifc: taux(tIfc), cp: taux(tCp), tauxNet, tauxImposable, pas,
      versions: [{ ...VERSION, du: `${x.du.slice(0, 7)}-01`, horaire: Math.round(horaire * 1e6) / 1e6, dimEur: hDim ? Math.round((eDim / hDim) * 1e6) / 1e6 : 0 }] };
    const reel = { heures: x.heures, brut: x.brut, ifc: x.ifc, cp: x.cp, netAvant: x.netAvant === undefined ? "" : x.netAvant, netPaye: x.netPaye === undefined ? "" : x.netPaye, transmis: false };
    return { erreurs: [], profil, reel, unSeulMois: mois(x.du) === mois(x.au), netConnu: !!av, impotConnu: !!(av && np) };
  }

  // ---------------------------------------------------------------- liste « À faire »
  // Tous les mois déclarés depuis un an, et les 3 derniers mois pour le reste.
  const deMois = (mk) => { const [y, m] = mk.split("-").map(Number), n = `${C.MOIS[m - 1]} ${y}`; return (/^[ao]/i.test(n) ? "d'" : "de ") + n; };
  function aFaire(state, today) {
    today = today || C.todayIso();
    const p = normaliser(state.paie), prefs = state.prefs || {}, l = [];
    const nEntrees = (state.entries || []).length, bulletins = p.contrats.some((c) => Object.keys(c.reels || {}).length);
    const A = (type, mk, texte, echeance, ignorable) => l.push({ cle: `${type}|${mk || ""}`, type, mk, texte, echeance: echeance || null, retard: !!echeance && today >= echeance && type !== "actualisation", ignorable: !!ignorable });
    if (prefs.inscrit !== false && (nEntrees || p.contrats.length || num(p.are.aj))) {
      const toutes = unites(state, today), pts = (n) => `${n} point${n > 1 ? "s" : ""}`;
      for (let k = 0; k <= 12; k++) {
        const mk = decaler(mois(today), -k), b = bilan(state, mk, today, toutes), [y, m] = mk.split("-").map(Number), M = `${C.MOIS[m - 1]} ${y}`, dM = deMois(mk);
        if (b.phase === "avant") continue;
        const fini = today > b.ech.fin, recent = k <= 3, actif = b.unites.length + b.vides.length > 0;
        const enCours = b.phase === "ouverte" && !b.decl;
        if (enCours) A("actualisation", mk, {
          encours: `L'actualisation ${dM} est ouverte, mais attendez la fin du mois`,
          incomplet: `Corrigez ${pts(b.points.length)}, puis faites l'actualisation ${dM}`,
          vide: `Faites l'actualisation ${dM}. Aucun travail n'est noté : vérifiez-le d'abord`,
          pret: `Faites l'actualisation ${dM} : ${b.total.hSaisies} h et ${C.fmtNb(b.total.saisi)} € à recopier` }[b.etat], b.ech.cloture);
        else if (b.phase === "close" && !b.decl && recent && actif) A("nonnotee", mk, `Notez ce que vous avez déclaré pour ${M}. Si vous avez oublié l'actualisation, contactez France Travail`, null, true);
        if (b.decl && b.ecarts.length) A("ecart", mk, b.etat === "incomplet" ? `Corrigez ${M} pour vérifier votre déclaration` : `Votre déclaration ${dM} ne correspond plus à vos données`, b.phase === "ouverte" ? b.ech.cloture : null);
        else if (fini && recent && !enCours && b.points.length) A("points", mk, `Corrigez ${pts(b.points.length)} en ${M}`, null, true);
        const just = b.decl ? b.aJustifier : recent && fini ? b.unites.filter((u) => !(u.reel && u.reel.transmis)) : [];
        if (fini && just.length) A("justificatif", mk, `Vérifiez que ${just.length > 1 ? `les ${just.length} justificatifs` : "le justificatif"} ${dM} ${just.length > 1 ? "ont" : "a"} été envoyé${just.length > 1 ? "s" : ""}`, b.ech.justificatif, true);
      }
    }
    if (nEntrees >= 5 || p.contrats.length || bulletins) {
      const j = state.lastBackup ? C.dayNum(today) - C.dayNum(state.lastBackup.slice(0, 10)) : null;
      if (j == null || j > 30) A("sauvegarde", null, j == null ? "Faites une première sauvegarde : vos données ne sont que sur cet appareil" : `Faites une sauvegarde : la dernière date de ${j} jours`);
    }
    const ign = prefs.ignores || {}, rang = { ecart: 0, justificatif: 1, actualisation: 2, points: 3, nonnotee: 4, sauvegarde: 5 };
    l.sort((a, b) => b.retard - a.retard || (a.echeance || "9").localeCompare(b.echeance || "9") || rang[a.type] - rang[b.type]);
    return { liste: l.filter((x) => !(x.ignorable && ign[x.cle])), masques: l.filter((x) => x.ignorable && ign[x.cle]).length };
  }

  // Rappels pour le calendrier du téléphone : chaque mois, à 9 h, sans aucune donnée personnelle
  function agenda(today) {
    today = today || C.todayIso();
    const plat = (d) => d.replace(/-/g, ""), l = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Mes remplacements//FR", "CALSCALE:GREGORIAN"];
    for (const [id, jour, titre, texte] of [
      ["actualisation", 1, "Faire mon actualisation", "Vérifier le mois terminé puis valider sur le site de France Travail. Fermeture le 15."],
      ["verification", 12, "Vérifier mon actualisation", "Dernier rappel avant la fermeture du 15."],
      ["justificatifs", 25, "Envoyer mes justificatifs", "Vérifier les bulletins du mois précédent avant la fin du mois."]]) {
      const ici = `${mois(today)}-${C.pad(jour)}`, d = ici > today ? ici : `${decaler(mois(today), 1)}-${C.pad(jour)}`;
      l.push("BEGIN:VEVENT", `UID:remplacements-${id}@appareil`, `DTSTAMP:${plat(today)}T000000Z`, `DTSTART:${plat(d)}T090000`, "DURATION:PT15M", `RRULE:FREQ=MONTHLY;BYMONTHDAY=${jour}`,
        `SUMMARY:${titre}`, `DESCRIPTION:${texte}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${titre}`, "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
    }
    l.push("END:VCALENDAR");
    // lignes de 75 octets au plus, comme le demande le format
    const plier = (t) => { const out = []; let x = "", n = 0; for (const c of t) { const k = new TextEncoder().encode(c).length; if (n + k > 73) { out.push(x); x = " "; n = 1; } x += c; n += k; } return [...out, x].join("\r\n"); };
    return l.map(plier).join("\r\n") + "\r\n";
  }

  // ---------------------------------------------------------------- contrôles de saisie, import, fusion
  function erreursReel(x) {
    const m = [], A = (k, t) => m.push({ k, t });
    for (const [k, l] of [["heures", "les heures payées"], ["brut", "le total brut"], ["ifc", "l'indemnité de fin de contrat"], ["cp", "les congés payés"]]) {
      if (x[k] === "" || x[k] == null) A(k, `Indiquez ${l}${k === "ifc" || k === "cp" ? " (0 si aucun montant)" : ""}.`);
      else if (!(Number(x[k]) >= 0)) A(k, "Nombre illisible. Exemple : 157,30.");
      else if ((k === "heures" || k === "brut") && !(Number(x[k]) > 0)) A(k, "Ce nombre doit être supérieur à 0.");
    }
    for (const k of ["netAvant", "netPaye"]) if (x[k] !== "" && x[k] != null && !(Number(x[k]) >= 0)) A(k, "Nombre illisible. Exemple : 120,45.");
    if (!m.length) {
      if (x.ifc + x.cp >= x.brut) A("brut", "La fin de contrat et les congés payés dépassent le total brut. Vérifiez ces trois montants.");
      if (num(x.netAvant) > x.brut) A("netAvant", "Le net avant impôt ne peut pas dépasser le total brut.");
      if (num(x.netPaye) > (num(x.netAvant) || x.brut)) A("netPaye", num(x.netAvant) ? "Le net payé ne peut pas dépasser le net avant impôt." : "Le net payé ne peut pas dépasser le total brut.");
    }
    return m;
  }
  function erreursContrat(c, tous) {
    const m = [], A = (k, t) => m.push({ k, t });
    if (!String(c.lieu || "").trim()) A("lieu", "Indiquez l'employeur.");
    if ((tous || []).some((x) => x.id !== c.id && x.numero && x.numero === c.numero && norm(x.lieu) === norm(c.lieu))) A("numero", "Ce numéro de contrat existe déjà.");
    if (!C.isIso(c.du)) A("du", "Indiquez la date de début.");
    if (c.au && !C.isIso(c.au)) A("au", "Date de fin invalide.");
    else if (c.au && C.isIso(c.du) && c.au < c.du) A("au", "La date de fin est avant la date de début.");
    if (c.paiement && !/^\d{4}-(0[1-9]|1[0-2])$/.test(c.paiement)) A("paiement", "Mois de paiement invalide (exemple : 2026-12).");
    else if (c.paiement && C.isIso(c.du) && c.paiement < mois(c.du)) A("paiement", "Le mois de paiement est avant le début du contrat.");
    return m;
  }
  const verifierReel = (x) => erreursReel(x).map((e) => e.t);
  const verifierContrat = (c, tous) => erreursContrat(c, tous).map((e) => e.t);
  function validerPaie(x) { // structure d'un bloc « paie » venant d'un fichier
    if (x == null) return null;
    if (typeof x !== "object") return "Données de paie illisibles.";
    const f = x.profil;
    if (f) {
      for (const k of ["cloture", "ifc", "cp", "tauxNet", "tauxImposable", "pas"]) if (f[k] != null && !(Number(f[k]) >= 0)) return `Valeur invalide dans le profil : ${k}.`;
      if (f.versions && (!Array.isArray(f.versions) || f.versions.some((v) => !v || !C.isIso(v.du) || Object.keys(VERSION).some((k) => k !== "du" && v[k] != null && !(Number(v[k]) >= 0))))) return "Barème invalide dans le fichier.";
    }
    if (x.contrats != null && (!Array.isArray(x.contrats) || x.contrats.some((c) => !c || !c.id || verifierContrat(c, []).length
      || Object.entries(c.reels || {}).some(([k, r]) => !/^\d{4}-\d{2}$/.test(k) || verifierReel(r || {}).length)))) return "Un contrat du fichier est incomplet ou invalide.";
    if ((x.contrats || []).some((c) => Object.entries(c.paiements || {}).some(([a, b]) => ![a, b].every((z) => /^\d{4}-(0[1-9]|1[0-2])$/.test(z))))) return "Un mois de paie du fichier est invalide.";
    if (x.are && Object.entries(x.are.parMois || {}).some(([k, v]) => !/^\d{4}-\d{2}$/.test(k) || !(Number(v) >= 0 && Number(v) <= 31))) return "Un nombre de jours d'ARE est invalide.";
    if (x.declarations != null && (typeof x.declarations !== "object" || Object.values(x.declarations).some((d) => !d || !C.isIso(d.date) || !Array.isArray(d.lignes)))) return "Une déclaration du fichier est invalide.";
    return null;
  }
  function validerProfil(o) {
    if (!o || o.app !== "suivi-remplacements-profil" || !o.profil || !Array.isArray(o.profil.versions) || !o.profil.versions.length) return "Ce fichier n'est pas un profil de paie.";
    if (o.entries != null && (!Array.isArray(o.entries) || o.entries.some((e) => !e || !e.id || !C.isIso(e.date) || C.bloquants(e).length))) return "Une intervention du fichier est invalide.";
    return validerPaie({ profil: o.profil, contrats: o.contrats });
  }
  // N'écrase jamais un contrat, un bulletin ou une intervention déjà présents
  function importerProfil(state, o) {
    const p = normaliser(state.paie), info = { contrats: 0, contratsGardes: 0, entries: 0, ignorees: [] };
    const contrats = p.contrats.slice(), entries = (state.entries || []).slice();
    for (const c of o.contrats || []) {
      if (contrats.some((x) => x.id === c.id || (c.numero && x.numero === c.numero && norm(x.lieu) === norm(c.lieu)) || (!c.numero && x.du === c.du && x.au === c.au && norm(x.lieu) === norm(c.lieu)))) info.contratsGardes++;
      else { contrats.push(JSON.parse(JSON.stringify(c))); info.contrats++; }
    }
    for (const e of o.entries || []) {
      if (entries.some((x) => x.id === e.id || (x.date === e.date && x.statut !== "Annulé"))) info.ignorees.push(e.date);
      else { const c = { ...e }; if (c.contratId && !contrats.some((x) => x.id === c.contratId)) delete c.contratId; entries.push(c); info.entries++; }
    }
    const garde = p.profil.actif ? { pas: p.profil.pas } : {};
    return { state: { ...state, entries, paie: { ...p, profil: normaliser({ profil: { ...o.profil, ...garde, actif: true } }).profil, contrats } }, info };
  }
  function fusionner(local, distant) {
    const a = normaliser(local), b = normaliser(distant), map = new Map(a.contrats.map((c) => [c.id, c]));
    for (const c of b.contrats) {
      const l = map.get(c.id);
      if (!l) map.set(c.id, c);
      else { const recent = (c.updatedAt || 0) > (l.updatedAt || 0); map.set(c.id, recent ? { ...c, reels: { ...(l.reels || {}), ...(c.reels || {}) } } : { ...l, reels: { ...(c.reels || {}), ...(l.reels || {}) } }); }
    }
    const declarations = { ...b.declarations };
    for (const [k, d] of Object.entries(a.declarations)) if (!declarations[k] || (d.maj || 0) >= (declarations[k].maj || 0)) declarations[k] = d;
    return { profil: a.profil.actif ? a.profil : b.profil, autres: a.autres, are: { ...(a.are.aj ? a.are : b.are), parMois: { ...b.are.parMois, ...a.are.parMois } }, contrats: [...map.values()], declarations };
  }

  const Paie = { VERSION, PROFIL, r2, ent, norm, normaliser, decaler, echeances, employeur, candidats, contratDe, libelle, segments, versionPour,
    salaire, bulletin, net, ajuster, unites, bilan, comparer, are, areDuMois, controleAre, LIMITES, controleValeur, exemple, profilDepuisBulletin, aFaire, agenda, deMois, SMIC_LEGAL, smicLegal, baremeDu, prevision, totalContrat, ARE_MAX, ARE_CONFIRMER, SJR_MAX, totaux, texte, erreursReel, erreursContrat, verifierReel, verifierContrat, validerPaie, validerProfil, importerProfil, fusionner };
  if (typeof module !== "undefined" && module.exports) module.exports = Paie; else root.Paie = Paie;
})(typeof window !== "undefined" ? window : globalThis);
