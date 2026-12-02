/* Interface du suivi des remplacements. Données gardées sur l'appareil (localStorage). */
(function () {
  "use strict";
  // Page ou moteurs gardés en cache par une ancienne version : on recharge d'abord les bons fichiers
  if (!window.Core || window.Core.MOTEUR !== "2.4.0" || !window.Paie || !window.Paie.aFaire || !window.Coffre || !window.Guide || !window.Planning || !window.Paie.prevision) {
    if (window.__relance) return;
    window.__relance = true;
    ["core.js", "paie.js", "coffre.js", "guide.js", "planning.js", "app.js"].reduce((p, f) => p.then(() => new Promise((ok, non) => {
      const el = document.createElement("script"); el.src = f + "?v=2.4.0"; el.onload = ok; el.onerror = non; document.body.appendChild(el);
    })), Promise.resolve()).catch(() => { document.querySelector("#vue").textContent = "Mise à jour incomplète. Vérifiez la connexion, puis rouvrez l'appli."; });
    return;
  }
  const C = window.Core, Paie = window.Paie, Coffre = window.Coffre, Guide = window.Guide, Planning = window.Planning;
  const calculer = (st) => Paie.ajuster(st, C.calculer(st));
  const KEY = "suivi-remplacements.v1";
  const VERSION = "2.4.0";
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const parseNum = (v) => { if (v === "" || v == null) return ""; const n = Number(String(v).replace(/\s/g, "").replace(",", ".")); return Number.isFinite(n) ? n : NaN; };
  const numTxt = (v) => (v === "" || v == null ? "" : String(v).replace(".", ","));
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /android/i.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const mobile = window.matchMedia("(pointer: coarse)").matches;

  // ------------------------------------------------------------ stockage
  // L'appli peut être ouverte deux fois (icône et navigateur, deux onglets). Avant chaque écriture, on relit
  // le stockage et on fusionne ; « rev » augmente à chaque écriture et repère une fenêtre restée sur une ancienne version.
  let verrouille = false; // l'écran du code est affiché
  let stockageOK = true, illisible = false, avisConflit = false, brutConnu = null;
  const cloner = (x) => JSON.parse(JSON.stringify(x));
  function blank() {
    return { app: "suivi-remplacements", version: 1, settings: { ...C.DEFAULT_SETTINGS }, lieux: [], indispo: [], entries: [], prefs: {}, corbeille: [], lastBackup: null, rev: 0, paie: Paie.normaliser() };
  }
  function preparer(o) {
    if (!o || typeof o !== "object" || (o.entries != null && !Array.isArray(o.entries))) throw new Error("données illisibles");
    const vus = new Set();
    const lieux = (o.lieux || []).map((l, i) => { // identifiant stable, le même dans toutes les fenêtres
      let id = l.id || `l${i}-${Paie.norm(l.nom)}`;
      while (vus.has(id)) id += "+";
      vus.add(id); return { ...l, id };
    });
    return { ...blank(), ...o, entries: o.entries || [], lieux, indispo: o.indispo || [], corbeille: Array.isArray(o.corbeille) ? o.corbeille.filter((x) => x && x.cle) : [], rev: Number(o.rev) || 0,
      settings: { ...C.DEFAULT_SETTINGS, ...(o.settings || {}) }, prefs: o.prefs || {}, paie: Paie.normaliser(o.paie) };
  }
  const copies = () => { try { return Object.keys(localStorage).filter((k) => k.startsWith(KEY + ".secours")); } catch (e) { return []; } };
  function garderCopie(raw) { // ne jamais écraser des données illisibles sans en garder une copie
    if (copies().some((k) => localStorage.getItem(k) === raw)) return;
    localStorage.setItem(`${KEY}.secours.${Date.now()}`, raw);
  }
  function load() {
    let raw = null;
    try {
      localStorage.setItem(KEY + ".test", "1"); localStorage.removeItem(KEY + ".test");
      raw = localStorage.getItem(KEY);
    } catch (e) { stockageOK = false; return blank(); }
    brutConnu = raw;
    if (!raw) return blank();
    try { return preparer(JSON.parse(raw)); }
    catch (e) {
      illisible = true;
      try { garderCopie(raw); } catch (e2) { stockageOK = false; }
      return blank();
    }
  }
  let gen = 0; // change à chaque modification des données, pour ne pas refaire les mêmes calculs
  let state = load(), base = cloner(state); // base : dernière version commune avec le stockage
  // Intègre ce qu'une autre fenêtre a enregistré. Renvoie null si rien n'a changé.
  function synchroniser() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { return null; }
    if (!raw || raw === brutConnu) return null;
    let autre;
    try { autre = preparer(JSON.parse(raw)); } catch (e) { try { garderCopie(raw); } catch (e2) { /* stockage plein */ } return null; }
    const conflits = [], rev = Math.max(state.rev, autre.rev);
    // révision pas plus récente que la nôtre : fenêtre périmée, on réunit tout sans rien supprimer
    state = preparer(C.fusion3(autre.rev <= state.rev ? null : base, state, autre, conflits));
    state.rev = rev; brutConnu = raw; base = cloner(autre); gen++;
    if (conflits.length) avisConflit = true;
    return { manque: C.ilManque(state, autre) };
  }
  function ecrire() {
    if (illisible && !stockageOK) return; // la copie de secours n'a pas pu être faite : on ne touche à rien
    state.rev++; gen++; purger();
    const raw = JSON.stringify(state);
    try { localStorage.setItem(KEY, raw); brutConnu = raw; base = JSON.parse(raw); stockageOK = true; }
    catch (e) { stockageOK = false; toast("Impossible d'enregistrer sur cet appareil (stockage plein ou navigation privée). Faites une sauvegarde."); }
  }
  function save() {
    const der = histo[histo.length - 1];
    if (der && !der.apres) der.apres = partie();
    synchroniser(); ecrire(); renderBandeau();
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // Rafraîchir l'écran sans couper une saisie, une fenêtre ou un appui en cours
  let aRafraichir = false, appuye = false;
  const champActif = () => { const a = document.activeElement; return !!a && a.matches && a.matches("#vue input:not([type=checkbox]), #vue select, #vue textarea"); };
  function rafraichir() {
    if (!aRafraichir || modalResolve || appuye || champActif()) return;
    aRafraichir = false; render();
  }
  function recevoir() {
    const x = synchroniser(); if (!x) return;
    if (x.manque) ecrire();
    aRafraichir = true; renderBandeau(); if (champActif()) majApercu();
    rafraichir();
  }

  // Annuler les dernières actions, de la plus récente à la plus ancienne, sans toucher à ce qui a été
  // ajouté entre-temps (y compris dans une autre fenêtre). Gardé tant que l'appli reste ouverte.
  let histo = [];
  const partie = () => cloner({ entries: state.entries, paie: state.paie, lieux: state.lieux, indispo: state.indispo, settings: state.settings, corbeille: state.corbeille });
  function snapshot(label) { histo.push({ label, quand: Date.now(), avant: partie(), apres: null }); if (histo.length > 20) histo.shift(); }
  function annuler() {
    const a = histo.pop(); if (!a) return;
    synchroniser();
    Object.assign(state, C.fusion3(a.apres || partie(), a.avant, partie()));
    save(); render(); toast(`Action annulée : ${a.label}.`);
  }

  // Corbeille : ce qui est supprimé peut être repris pendant 30 jours
  const JOUR = 864e5;
  function purger() {
    const min = Date.now() - 30 * JOUR;
    state.corbeille = state.corbeille.filter((x) => x.date > min).sort((a, b) => b.date - a.date || a.cle.localeCompare(b.cle)).slice(0, 100);
  }
  function jeter(type, id, lib, objet, plus) {
    const t = Date.now();
    state.corbeille.unshift({ cle: `${type}|${id}|${t}`, type, id, lib, date: t, maj: t, objet: cloner(objet), ...(plus || {}) });
  }
  function reprendre(cle) { // renvoie un message si c'est impossible
    const x = state.corbeille.find((z) => z.cle === cle);
    if (!x) return "Cet élément n'est plus dans la corbeille.";
    const o = cloner(x.objet), t = Date.now(), p = state.paie, deja = "Cet élément existe déjà. Rien n'a été changé.";
    const contrat = x.type === "bulletin" ? p.contrats.find((c) => c.id === x.contrat) : null;
    if (x.type === "contrat") {
      if (p.contrats.some((c) => c.id === o.id)) return deja;
      const e = Paie.erreursContrat(o, p.contrats); if (e.length) return `Impossible de restaurer ce contrat : ${e[0].t}`;
    }
    if (x.type === "bulletin" && !contrat) return "Restaurez d'abord le contrat de ce bulletin.";
    if ((x.type === "intervention" && state.entries.some((e) => e.id === o.id)) || (x.type === "lieu" && state.lieux.some((l) => l.id === o.id))
      || (x.type === "indispo" && state.indispo.some((i) => cleIndispo(i) === cleIndispo(o))) || (x.type === "barème" && p.profil.versions.some((v) => v.du === o.du))
      || (x.type === "déclaration" && p.declarations[x.id]) || (contrat && (contrat.reels || {})[x.mois])) return deja;
    snapshot("restauration depuis la corbeille");
    if (x.type === "intervention") state.entries.push({ ...o, updatedAt: t });
    else if (x.type === "contrat") {
      p.contrats.push({ ...o, updatedAt: t });
      for (const e of state.entries) if ((x.liens || []).includes(e.id) && !e.contratId) { e.contratId = o.id; e.updatedAt = t; }
    } else if (x.type === "lieu") state.lieux.push(o);
    else if (x.type === "indispo") { state.indispo.push(o); state.indispo.sort((a, b) => a.du.localeCompare(b.du)); }
    else if (x.type === "barème") { p.profil.versions.push(o); p.profil.versions.sort((a, b) => a.du.localeCompare(b.du)); }
    else if (x.type === "déclaration") p.declarations[x.id] = { ...o, maj: t };
    else if (contrat) { contrat.reels = { ...(contrat.reels || {}), [x.mois]: { ...o, updatedAt: t } }; contrat.updatedAt = t; }
    state.corbeille = state.corbeille.filter((z) => z.cle !== cle);
    save(); return null;
  }

  // ------------------------------------------------------------ état de l'écran
  const now = C.todayIso();
  const ui = { vue: "planning", semaines: 4, moisMode: "mois", filtre: "tout", recherche: "", ouverts: {}, defile: {}, derniere: null,
    paie: +now.slice(8) <= 15 ? Paie.decaler(now.slice(0, 7), -1) : now.slice(0, 7), // jusqu'au 15, on déclare le mois précédent
    // Synthèse et Paie affichent toujours le même mois
    get y() { return +this.paie.slice(0, 4); }, set y(v) { this.paie = `${v}-${this.paie.slice(5)}`; },
    get m() { return +this.paie.slice(5); }, set m(v) { this.paie = `${this.paie.slice(0, 4)}-${C.pad(v)}`; } };
  let draft = nouveauBrouillon(), depart = sigBrouillon(draft); // depart : la saisie avant toute modification

  function nouveauBrouillon(date) {
    const t = C.todayIso(), d = date === "" ? "" : date || t, p = state.prefs || {};
    const debut = p.debut || "", fin = p.fin || "", mode = p.mode || "horaires";
    return {
      id: null, aConfirmer: false, auto: date == null, date: d, lieu: p.lieu || "", personne: "", motif: "", statut: Planning.statutAuto({ mode, debut, fin }, d), statutTouche: false,
      mode, debut, fin, pause: p.pause != null ? p.pause : 0, pauseAutre: false,
      heures: "", jours: p.mode === "jour" ? 1 : null, km: "", frais: "", taux: "", paye: false, datePaie: "", commentaire: "",
      repeter: false, au: "", joursSem: [true, true, true, true, true, false, false], feries: true, sauterIndispo: true, details: false, contratId: "",
    };
  }
  function brouillonDepuis(e) {
    return {
      ...nouveauBrouillon(e.date), id: e.id, lieu: e.lieu || "", personne: e.personne || "", motif: e.motif || "", statut: e.statut, statutTouche: true,
      mode: e.mode, debut: e.debut || "", fin: e.fin || "", pause: e.pause || 0, pauseAutre: ![0, 15, 30, 45, 60].includes(+e.pause || 0),
      heures: e.mode === "heures" ? numTxt(e.heures) : "", jours: e.jours == null ? null : e.jours, km: numTxt(e.km), frais: numTxt(e.frais),
      taux: numTxt(e.taux), paye: !!e.paye, datePaie: e.datePaie || "", commentaire: e.commentaire || "", createdAt: e.createdAt, contratId: e.contratId || "", aConfirmer: !!e.aConfirmer, vu: e.updatedAt || 0,
      details: !!(e.personne || e.motif || e.km || e.frais || e.taux || e.paye || e.commentaire),
    };
  }
  function sigBrouillon(d) { return JSON.stringify({ ...d, details: 0, pauseAutre: 0, statutTouche: 0, auto: 0, vu: 0, createdAt: 0 }); }
  const saisieModifiee = () => sigBrouillon(draft) !== depart;
  function poser(d, dejaModifie) { draft = d; depart = dejaModifie ? "" : sigBrouillon(d); ui.derniere = null; noter(); }
  // Remplace la saisie en cours, après confirmation si elle n'est pas enregistrée
  async function remplacer(d, dejaModifie) {
    if (saisieModifiee()) {
      const x = await modal({ titre: "Une saisie n'est pas enregistrée", html: `<p>${esc(nomSaisie(draft))}</p><p>Si vous continuez, vous perdrez cette saisie.</p>`,
        boutons: [["garder", "Garder cette saisie", "prim"], ["ok", "Continuer et la perdre", "danger"]] });
      if (x !== "ok") { if (x === "garder") aller("saisir"); return false; }
    }
    poser(typeof d === "function" ? d() : d, dejaModifie);
    return true;
  }
  const nomSaisie = (d) => [d.id ? "Modification" : "Nouvelle intervention", d.lieu, C.isIso(d.date) ? C.dateCourte(d.date) : ""].filter(Boolean).join(", ");

  // Saisie en cours gardée sur l'appareil. Chaque fenêtre a la sienne, qui n'est jamais reprise sans votre accord ailleurs.
  const P_BROUILLON = KEY + ".brouillon.", onglet = uid();
  let orphelins = [], aReprendre = null, noterTimer = null;
  const lireCle = (k) => { let x = null; try { x = localStorage.getItem(k); } catch (e) { return null; } if (x == null) return null; try { return JSON.parse(x) || {}; } catch (e) { return {}; } };
  const oterCle = (k) => { try { localStorage.removeItem(k); } catch (e) { /* stockage refusé */ } };
  function noterMaintenant() {
    clearTimeout(noterTimer); noterTimer = null;
    const d = saisieModifiee() ? draft : null, f = modalInfo && modalInfo.cle && modalModifie() ? { cle: modalInfo.cle, sig: modalInfo.sig, titre: modalInfo.titre, champs: champsModal() } : null;
    if (!d && !f) oterCle(P_BROUILLON + onglet);
    else try { localStorage.setItem(P_BROUILLON + onglet, JSON.stringify({ maj: Date.now(), draft: d, fenetre: f })); } catch (e) { /* stockage plein : déjà signalé */ }
  }
  function noter() { clearTimeout(noterTimer); noterTimer = setTimeout(noterMaintenant, 250); }
  async function retrouverBrouillons() {
    try { // même fenêtre rechargée : on reprend directement
      const avant = sessionStorage.getItem("onglet"), x = avant && lireCle(P_BROUILLON + avant);
      sessionStorage.setItem("onglet", onglet);
      if (x && x.maj > Date.now() - 7 * JOUR) {
        if (x.draft && typeof x.draft === "object") { draft = { ...nouveauBrouillon(), ...x.draft }; depart = ""; ui.repris = true; }
        if (x.fenetre) localStorage.setItem(`${P_BROUILLON}f${onglet}`, JSON.stringify({ maj: x.maj, fenetre: x.fenetre }));
        noterMaintenant();
      }
      if (avant) oterCle(P_BROUILLON + avant);
    } catch (e) { /* stockage refusé */ }
    let ouvertes = null;
    if (navigator.locks && navigator.locks.query) try {
      navigator.locks.request(P_BROUILLON + onglet, () => new Promise(() => {})).catch(() => {});
      ouvertes = new Set((await navigator.locks.query()).held.map((l) => l.name));
    } catch (e) { ouvertes = null; }
    let cles = []; try { cles = Object.keys(localStorage).filter((k) => k.startsWith(P_BROUILLON) && k !== P_BROUILLON + onglet); } catch (e) { return; }
    for (const k of cles) {
      const x = lireCle(k);
      if (!x || !(x.maj > Date.now() - 7 * JOUR) || (!x.draft && !x.fenetre)) { oterCle(k); continue; }
      // ne pas proposer ce qui est encore ouvert dans une autre fenêtre
      if (k === `${P_BROUILLON}f${onglet}` || (ouvertes ? !ouvertes.has(k) : x.maj < Date.now() - 5 * 60e3)) orphelins.push({ k, ...x });
    }
    renderBandeau();
  }
  async function reprendreSaisie(k) {
    const o = orphelins.find((x) => x.k === k), x = o && lireCle(k);
    if (!x) { orphelins = orphelins.filter((z) => z.k !== k); renderBandeau(); return; }
    if (x.draft) {
      if (!(await remplacer({ ...nouveauBrouillon(), ...x.draft }, true))) return;
      delete o.draft; noterMaintenant();
      if (x.fenetre) localStorage.setItem(k, JSON.stringify({ maj: x.maj, fenetre: x.fenetre })); else { oterCle(k); orphelins = orphelins.filter((z) => z.k !== k); }
      if (ui.vue === "saisir") render(); else aller("saisir");
      return;
    }
    const [type, ...reste] = x.fenetre.cle.split("|"), id = reste.join("|");
    if (type === "bulletin" && !Paie.unites(state).some((u) => u.key === id && u.contrat)) { toast("Ce contrat n'existe plus. Regardez dans la corbeille (Réglages)."); return; }
    aReprendre = { k, ...x.fenetre };
    if (type === "contrat") await editerContrat(id);
    else if (type === "bulletin") await saisirBulletin(id);
    else if (type === "declaration") { ui.paie = id; aller("paie"); await noterDeclaration(); }
    else if (type === "assistant") await assistantBulletin();
    aReprendre = null;
  }

  function entreeDepuis(d, date, id) {
    const t = Date.now();
    // sans choix de votre part, chaque jour d'une période reçoit son propre statut
    const statut = d.id || d.statutTouche ? d.statut : Planning.statutAuto(d, date);
    return {
      id: id || uid(), date, lieu: d.lieu.trim(), personne: d.personne.trim(), motif: d.motif.trim(), statut, aConfirmer: statut === "Prévu" && !!d.aConfirmer, mode: d.mode,
      debut: d.mode === "horaires" ? d.debut : "", fin: d.mode === "horaires" ? d.fin : "", pause: d.mode === "horaires" ? (d.pause === "" ? 0 : parseNum(d.pause)) : 0,
      heures: d.mode === "heures" ? C.parseDuree(d.heures) : "", jours: d.mode === "jour" ? d.jours : d.jours,
      km: parseNum(d.km), frais: parseNum(d.frais), taux: parseNum(d.taux), paye: !!d.paye,
      datePaie: d.paye ? (d.datePaie || C.todayIso()) : "", commentaire: d.commentaire.trim(), contratId: d.contratId || "", createdAt: d.createdAt || t, updatedAt: t,
    };
  }
  function datesDuBrouillon() {
    if (!draft.repeter || !draft.au) return C.isIso(draft.date) ? { dates: [draft.date], erreur: null } : { dates: [], erreur: null };
    return C.datesPeriode(draft.date, draft.au, draft.joursSem, { feries: draft.feries, sauterIndispo: draft.sauterIndispo }, state.settings, state);
  }

  // Calcul de l'aperçu : on ajoute les futures lignes aux données existantes
  function apercu() {
    const per = datesDuBrouillon();
    const dates = per.dates.slice(0, 400);
    const autres = state.entries.filter((e) => e.id !== draft.id);
    const temps = dates.map((dt, i) => entreeDepuis(draft, dt, "tmp" + i));
    const proto = entreeDepuis(draft, draft.date, "proto");
    const bloq = C.bloquants(proto);
    if (draft.repeter && !draft.au) bloq.push("Indiquez la date de fin de la période (ou décochez « plusieurs jours »).");
    if (per.erreur) bloq.push(per.erreur);
    const calc = calculer({ ...state, entries: [...autres, ...temps] });
    const res = temps.map((e) => calc.res[e.id]);
    const deja = dates.filter((dt) => autres.some((e) => e.date === dt && e.statut !== "Annulé"));
    const alertes = new Map();
    for (const r of res) for (const a of r.alertes) alertes.set(a, (alertes.get(a) || 0) + 1);
    if (parseNum(draft.taux)) { const c = Paie.controleValeur("s.taux", parseNum(draft.taux)); if (c.erreur || c.alerte) alertes.set(`Taux horaire : ${c.erreur || c.alerte}`, 1); }
    for (const e of temps) {
      const f = Paie.contratDe(state.paie, e); let a = null;
      if (f.ambigu) a = "Plusieurs contrats possibles ce jour-là : choisissez le contrat.";
      else if (f.choix && (e.date < f.contrat.du || (f.contrat.au && e.date > f.contrat.au))) a = "La date est en dehors du contrat choisi.";
      if (a) alertes.set(a, (alertes.get(a) || 0) + 1);
    }
    // la saisie crée-t-elle vraiment un écart avec un mois déjà déclaré ?
    // (seulement les mois touchés : ancienne et nouvelle dates, et le lendemain pour une nuit)
    const touches = new Set([...temps, ...state.entries.filter((e) => e.id === draft.id)].flatMap((e) => [e.date, C.addDays(e.date, 1)]).map((x) => x.slice(0, 7)));
    for (const mk of touches) {
      if (!state.paie.declarations[mk]) continue;
      const ec = (entries) => JSON.stringify(Paie.bilan({ ...state, entries }, mk).ecarts);
      const apres = ec([...autres, ...temps]);
      if (apres !== "[]" && apres !== ec(state.entries)) alertes.set(`Écart avec votre déclaration ${Paie.deMois(mk)} : il faudra la faire corriger.`, 1);
    }
    const premier = res[0];
    const jours = res.reduce((t, r) => t + (r.e.statut === "Prévu" ? (r.joursPrevus || 0) : r.jours), 0), prevus = temps.filter((e) => e.statut === "Prévu").length;
    return {
      dates, deja, bloq, premier, calc, prevus,
      alertes: [...alertes.entries()].map(([a, n]) => (dates.length > 1 && n > 1 ? `${a} (${n} dates)` : a)),
      heures: res.reduce((t, r) => t + r.m.dur, 0), nuit: res.reduce((t, r) => t + r.m.nuit, 0),
      jours, montant: C.arrondi(res.reduce((t, r) => t + r.montant, 0)), frais: C.arrondi(res.reduce((t, r) => t + r.frais, 0)),
      declarer: C.arrondi(res.reduce((t, r) => t + (r.declarer || 0), 0)), couvert: res.some((r) => r.couvert), bulletin: res.some((r) => r.source === "bulletin"),
    };
  }

  // ------------------------------------------------------------ icônes
  const ICO = {
    saisir: '<path d="M12 5v14M5 12h14"/>',
    journal: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    mois: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    reglages: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    gauche: '<path d="M15 18l-6-6 6-6"/>', droite: '<path d="M9 18l6-6-6-6"/>', alerte: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    lune: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  };
  const ico = (n, cls) => `<svg class="ico ${cls || ""}" viewBox="0 0 24 24" aria-hidden="true">${ICO[n]}</svg>`;

  // ------------------------------------------------------------ rendu général
  const TITRES = { planning: "Planning", saisir: "Saisir", journal: "Journal", mois: "Synthèse", paie: "Ma fin de mois", reglages: "Réglages", aide: "Aide", afaire: "À faire" };
  // Retrouver le même bouton ou champ après un nouvel affichage
  function signature(el) {
    if (!el || !el.matches || el === document.body) return null;
    if (el.id) return "#" + CSS.escape(el.id);
    if (el.tagName === "SUMMARY" && el.parentNode.dataset.d) return `details[data-d="${CSS.escape(el.parentNode.dataset.d)}"] > summary`;
    const at = [...el.attributes].filter((a) => a.name.startsWith("data-") && a.name !== "data-sig");
    return at.length ? el.tagName.toLowerCase() + at.map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("") : null;
  }
  function refocaliser(sig) {
    const el = sig && $(sig); if (!el || !el.offsetParent) return false;
    el.focus({ preventScroll: true }); return document.activeElement === el;
  }
  // Partie qu'on peut ouvrir ou fermer, et qui garde son état
  function pli(cle, titre, corps, o) {
    o = o || {};
    const ouvert = ui.ouverts[cle] != null ? ui.ouverts[cle] : o.ouvert;
    return `<details class="pli ${o.cls || ""}" data-d="${esc(cle)}" ${ouvert ? "open" : ""}><summary><span>${titre}</span>${o.info ? `<small>${o.info}</small>` : ""}</summary><div class="pli-corps">${corps}</div></details>`;
  }
  // Bouton « ? » : l'explication s'ouvre sous le champ, sans quitter la saisie
  const motTexte = (k) => { const m = Guide.MOTS[k]; return `<p>${m.d}</p>${m.ex ? `<p><strong>Exemple :</strong> ${m.ex}</p>` : ""}${m.ou ? `<p><strong>Où le trouver :</strong> ${m.ou}</p>` : ""}`; };
  const motBtn = (k) => `<button type="button" class="mot-btn" data-act="mot" data-val="${k}" aria-expanded="false" aria-label="Explication : ${esc(Guide.MOTS[k].t)}">?</button>`;
  const avecMot = (html, k) => (k ? `<div class="avec-mot">${html}${motBtn(k)}</div>` : html);
  const lienExterne = (k, txt, cls) => `<a class="${cls || "lien"}" href="${Guide.LIENS[k]}" target="_blank" rel="noopener noreferrer">${txt}<span class="invisible"> (ouvre un nouvel onglet)</span></a>`;

  function render() {
    if (verrouille) return;
    const a = document.activeElement, sig = a && a.closest("#vue") ? signature(a) : null;
    const sel = sig && a.matches("input[type=text], input[type=search], textarea") ? [a.selectionStart, a.selectionEnd] : null;
    afficher();
    if (sig && refocaliser(sig) && sel) try { document.activeElement.setSelectionRange(...sel); } catch (e) { /* champ sans curseur */ }
  }
  let vueAffichee = null;
  function afficher() {
    vueAffichee = ui.vue;
    $("#titre").textContent = draft.id && ui.vue === "saisir" ? "Modifier" : TITRES[ui.vue];
    $("#btn-reglages").setAttribute("aria-current", ui.vue === "reglages" ? "page" : "false");
    document.querySelectorAll(".nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.vue === ui.vue ? "page" : "false"));
    const v = $("#vue");
    v.innerHTML = { planning: vuePlanning, saisir: vueSaisir, journal: vueJournal, mois: vueMois, paie: vuePaie, reglages: vueReglages, aide: vueAide, afaire: vueAFaire }[ui.vue]();
    if (ui.vue === "saisir") majApercu();
    renderBandeau();
  }
  function montrerVue(vue, haut) {
    ui.defile[ui.vue] = window.scrollY; ui.vue = vue;
    render(); window.scrollTo(0, haut || 0);
    if (!modalResolve && !verrouille) $("#titre").focus({ preventScroll: true });
  }
  // Chaque changement d'écran s'ajoute à l'historique : le bouton Retour revient à l'écran précédent
  function aller(vue) {
    if (ui.vue === vue) { window.scrollTo(0, 0); return; }
    history.pushState({ vue }, "", "#" + vue);
    montrerVue(vue);
  }

  let cacheFaire = { cle: "", r: null };
  function aFaire() {
    const cle = `${gen}|${C.todayIso()}`;
    if (cacheFaire.cle !== cle) cacheFaire = { cle, r: Paie.aFaire(state) };
    return cacheFaire.r;
  }
  const boutonFaire = (x) => (x.type === "sauvegarde" ? ["sauvegarder", ""] : ["voirPaie", x.mk]);
  const echeance = (x) => (!x.echeance ? "" : x.type === "actualisation" ? `Au plus tard le ${C.dateCourte(x.echeance)}` : x.retard ? `En retard : échéance avant le ${C.dateCourte(x.echeance)}` : `Avant le ${C.dateCourte(x.echeance)}`);
  function rappelUrgent() {
    const l = aFaire().liste, x = l[0]; if (!x) return "";
    const [act, v] = boutonFaire(x), e = echeance(x);
    return `<div class="bandeau ${x.retard || x.type === "ecart" ? "rouge" : ""}">${esc(x.texte)}.${e ? ` ${e}.` : ""} <button class="lien" data-act="${act}" data-val="${v}">${act === "sauvegarder" ? "Sauvegarder" : "Voir"}</button>${l.length > 1 ? ` <button class="lien" data-act="aller" data-val="afaire">Tout voir (${l.length})</button>` : ""}</div>`;
  }
  function renderBandeau() {
    if (verrouille) return;
    const b = $("#bandeau"); const msgs = [];
    if (!stockageOK) msgs.push(`<div class="bandeau rouge">Cet appareil refuse d'enregistrer les données (navigation privée ?). Ce que vous saisissez sera perdu à la fermeture.</div>`);
    if (isIOS && !standalone && !(state.prefs || {}).installVu)
      msgs.push(`<div class="bandeau">Sur iPhone, ajoutez l'appli à l'écran d'accueil (bouton Partager puis « Sur l'écran d'accueil »). Sinon, Safari peut effacer vos données après 7 jours sans visite. <button class="lien" data-act="installVu">Compris</button></div>`);
    if (illisible) msgs.push(`<div class="bandeau rouge">Vos données étaient illisibles à l'ouverture. Une copie a été gardée. Restaurez une sauvegarde dans Réglages. <button class="lien" data-act="copieSecours">Télécharger la copie</button></div>`);
    if (avisConflit) msgs.push(`<div class="bandeau">Un même élément a été modifié dans deux fenêtres : vérifiez vos dernières modifications. Évitez de garder l'appli ouverte deux fois. <button class="lien" data-act="conflitVu">Compris</button></div>`);
    for (const o of orphelins.slice(0, 2))
      msgs.push(`<div class="bandeau">Saisie non enregistrée du ${new Date(o.maj).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} : ${esc(o.draft ? nomSaisie(o.draft) : o.fenetre.titre)}. <button class="lien" data-act="reprendreSaisie" data-val="${esc(o.k)}">Reprendre</button> <button class="lien" data-act="jeterSaisie" data-val="${esc(o.k)}">Supprimer</button></div>`);
    if (ui.vue !== "afaire" && ui.vue !== "planning") { // une seule chose à la fois, la plus urgente ; le reste est dans « À faire »
      const x = aFaire().liste[0];
      if (x && !(ui.vue === "paie" && x.mk === ui.paie)) msgs.push(rappelUrgent());
    }
    const html = msgs.join(""); if (b.dataset.html !== html) { b.innerHTML = html; b.dataset.html = html; }
  }
  function vueAFaire() {
    const { liste, masques } = aFaire();
    return `<p class="aide">L'appli vérifie tous les mois déclarés depuis un an. Pour les autres, elle vérifie les 3 derniers mois.</p>
      ${liste.map((x) => { const [act, v] = boutonFaire(x), e = echeance(x); return `<section class="carte tache ${x.retard || x.type === "ecart" ? "urgent" : ""}"><p><strong>${esc(x.texte)}</strong></p>${e ? `<p class="aide">${e}</p>` : ""}
        <div class="u-act"><button type="button" class="chip" data-act="${act}" data-val="${v}">${act === "sauvegarder" ? "Sauvegarder" : "Voir"}</button>${x.ignorable ? `<button type="button" class="chip" data-act="masquer" data-val="${esc(x.cle)}">Masquer ce rappel</button>` : ""}</div></section>`; }).join("")
        || `<section class="etat ok"><h2>Rien à faire</h2><p>L'appli n'a trouvé aucun rappel. Vérifiez aussi vos messages dans votre espace France Travail.</p></section>`}
      ${masques ? `<button type="button" class="btn sec plein" data-act="demasquer">Réafficher les rappels masqués (${masques})</button>` : ""}
      <section class="carte"><h2>Rappels sur mon téléphone</h2>
      <p>L'appli ne peut pas vous prévenir quand elle est fermée. Vous pouvez ajouter des rappels au calendrier de votre téléphone :</p>
      <ul><li>le 1er : faire l'actualisation ;</li><li>le 12 : vérifier qu'elle est faite ;</li><li>le 25 : envoyer les justificatifs.</li></ul>
      <button type="button" class="btn sec plein" data-act="agenda">Ajouter à mon calendrier</button>
      <p class="aide">Ouvrez le fichier avec votre calendrier, puis acceptez les 3 rappels. Ils reviendront chaque mois à 9 h. Le fichier ne contient aucune donnée personnelle. Importez-le une seule fois pour éviter les doublons. Vous pourrez supprimer les rappels depuis votre calendrier.</p></section>`;
  }

  // ------------------------------------------------------------ écran Planning
  const jourCourt = (d) => `${C.JOURS_COURTS[C.weekday(d) - 1]} ${+d.slice(8)}`;
  const heuresDe = (x) => (x.plage ? `${C.hm(x.plage.deb)} → ${C.hm(x.plage.fin % 1440)}` : "Heure à préciser");
  const finLendemain = (x) => (x.plage && x.plage.fin > 1440 ? `fin ${jourCourt(C.addDays(x.date, 1))}` : "");
  const notesDe = (x) => (x.notes.length ? `<ul class="al">${x.notes.map((t) => `<li><b>À vérifier :</b> ${esc(t)}</li>`).join("")}</ul>` : "");
  const infosDe = (x) => [x.e.personne && `Remplace ${x.e.personne}`, x.e.motif].filter(Boolean).map(esc).join(" · ");
  const boutonsConf = (x) => `<div class="u-act"><button type="button" class="chip" data-act="planOk" data-val="${esc(x.e.id)}">C'est confirmé</button><button type="button" class="chip" data-edit="${esc(x.e.id)}">Modifier</button><button type="button" class="chip" data-act="planNon" data-val="${esc(x.e.id)}">Annulé</button></div>`;
  const resumeDe = (x, today) => `${Planning.quand(x.date, today) ? `${Planning.quand(x.date, today)}, ` : ""}${C.dateLongue(x.date)}, ${x.plage ? `de ${C.hm(x.plage.deb)} à ${C.hm(x.plage.fin % 1440)}${x.plage.fin > 1440 ? " le lendemain" : ""}` : "heure à préciser"}${x.e.lieu ? `, ${esc(x.e.lieu)}` : ""}`;
  const periode = (c) => (c.du === c.au ? `le ${C.dateCourte(c.du)}` : c.au ? `du ${C.dateCourte(c.du)} au ${C.dateCourte(c.au)}` : `depuis le ${C.dateCourte(c.du)}, sans date de fin`);

  function planHaut(p) {
    const d = new Date(p.now), x = p.prochain, pe = p.peutEtre;
    let h = `<p class="aide centre">Nous sommes le ${C.dateLongue(p.today)}, il est ${C.pad(d.getHours())}:${C.pad(d.getMinutes())}.</p>`;
    for (const c of p.enCours) h += `<section class="prochain encours"><h2>En ce moment</h2><p class="p-heure">Jusqu'à ${C.hm(c.plage.fin % 1440)}</p>
      <p>${c.fin - p.now > 0 ? `Encore ${Planning.duree(c.fin - p.now)}. ` : ""}Commencé ${c.date === p.today ? "aujourd'hui" : "hier"} à ${C.hm(c.plage.deb)}.</p><p class="p-lieu">${esc(c.e.lieu || "Lieu non noté")}</p>${infosDe(c) ? `<p>${infosDe(c)}</p>` : ""}${c.e.commentaire ? `<p class="p-note">${esc(c.e.commentaire)}</p>` : ""}${notesDe(c)}
      <button type="button" class="btn sec plein" data-edit="${esc(c.e.id)}">Voir ou modifier</button></section>`;
    if (x) {
      const q = Planning.quand(x.date, p.today), dl = Planning.delai(x, p.now, p.today), nuit = Planning.nuitDe(x), fl = finLendemain(x);
      h += `<section class="prochain"><h2>Prochain remplacement</h2>
        ${q ? `<p class="p-jour">${q}</p><p class="p-date">${C.dateLongue(x.date)}</p>` : `<p class="p-jour">${C.dateLongue(x.date)}</p>`}
        ${nuit ? `<p><strong>Attention : ${nuit}</strong></p>` : ""}
        <p class="p-heure">${heuresDe(x)}${fl ? ` <small>(${fl})</small>` : ""}</p>
        ${x.phase === "jour" ? "<p>L'heure n'est pas notée. Le travail a peut-être déjà commencé ou est terminé.</p>" : ""}
        ${[dl, x.duree ? `${C.fmtH(x.duree)} de travail` : "", x.plage && +x.e.pause ? `pause de ${esc(x.e.pause)} min` : ""].filter(Boolean).length ? `<p class="p-delai">${[dl && `<strong>${dl[0].toUpperCase() + dl.slice(1)}</strong>`, x.duree ? `${C.fmtH(x.duree)} de travail` : "", x.plage && +x.e.pause ? `pause de ${esc(x.e.pause)} min` : ""].filter(Boolean).join(" · ")}</p>` : ""}
        <p class="p-lieu">${esc(x.e.lieu || "Lieu non noté")}</p>
        ${infosDe(x) ? `<p>${infosDe(x)}</p>` : ""}${x.e.commentaire ? `<p class="p-note">${esc(x.e.commentaire)}</p>` : ""}
        ${notesDe(x)}
        <button type="button" class="btn sec plein" data-edit="${esc(x.e.id)}">Voir ou modifier</button>
        ${p.ensuite ? `<p class="p-ensuite"><strong>Ensuite :</strong> ${resumeDe(p.ensuite, p.today)}.</p>` : `<p class="p-ensuite">Aucun autre remplacement confirmé n'est noté ensuite.</p>`}</section>`;
    } else h += `<section class="prochain vide-p"><h2>Prochain remplacement</h2><p class="p-jour">${pe.length ? "Rien de confirmé" : p.enCours.length ? "Rien de noté ensuite" : "Rien de noté"}</p>
      <p>${pe.length ? "Les remplacements ci-dessous sont encore à confirmer." : "Aucun prochain remplacement n'est noté dans l'appli. Vérifiez vos messages et vos contrats avant de conclure que vous êtes libre."}</p>
      <button type="button" class="btn prim plein" data-act="aller" data-val="saisir">Ajouter un remplacement</button></section>`;
    if (pe.length) h += `<section class="etat attente"><h2>${x ? "Peut-être avant" : "À confirmer"}</h2>${pe.slice(0, 3).map((c) => `<p>${resumeDe(c, p.today)}.${Planning.nuitDe(c) ? ` <strong>Attention : ${Planning.nuitDe(c)}.</strong>` : ""}</p>${notesDe(c)}${boutonsConf(c)}`).join("<hr>")}${pe.length > 3 ? `<p class="aide">Et ${pe.length - 3} autre(s) dans la liste.</p>` : ""}</section>`;
    if (p.sansHoraire.length) h += `<section class="etat ${p.avantProchain.length ? "non" : "attente"}"><h2>${p.avantProchain.length ? "Planning peut-être incomplet" : "Horaires à ajouter"}</h2>
      <p>${p.avantProchain.length ? `Ces contrats n'ont aucun horaire à venir. <strong>Vous travaillez peut-être ${x ? "avant la date affichée" : "bientôt"}.</strong>` : "Ces contrats commencent plus tard et n'ont encore aucun horaire."}</p>
      ${p.sansHoraire.slice(0, 5).map((c) => `<p><b>${esc(c.lieu)}</b>, ${esc(Paie.libelle(c))}, ${periode(c)}</p><div class="u-act"><button type="button" class="chip" data-act="planContrat" data-val="${esc(c.id)}">Ajouter les horaires</button><button type="button" class="chip" data-act="contrat" data-val="${esc(c.id)}">Voir le contrat</button></div>`).join("")}${p.sansHoraire.length > 5 ? `<p class="aide">Et ${p.sansHoraire.length - 5} autre(s) contrat(s).</p>` : ""}</section>`;
    const av = p.aValider;
    if (av.length) h += pli("plan-valider", "Remplacements passés à mettre à jour", `<p class="aide">Indiquez s'ils ont eu lieu. Si les horaires ont changé, touchez « Modifier ».</p>
      ${av.slice(0, 5).map((c) => `<div class="unite a"><b>${esc(c.e.lieu || "Lieu non noté")}</b><p>${C.dateLongue(c.date)}, ${c.plage ? `${heuresDe(c)}${finLendemain(c) ? ` (${finLendemain(c)})` : ""}` : c.duree ? C.fmtH(c.duree) : "journée"}${c.incertain ? " · n'était pas confirmé" : ""}</p>
        <div class="u-act"><button type="button" class="chip" data-act="planFait" data-val="${esc(c.e.id)}">Fait comme prévu</button><button type="button" class="chip" data-edit="${esc(c.e.id)}">Modifier</button><button type="button" class="chip" data-act="planNon" data-val="${esc(c.e.id)}">Annulé</button></div></div>`).join("")}
      ${av.length > 5 ? `<p class="aide">Les ${av.length - 5} autres s'afficheront ensuite.</p>` : ""}`, { info: String(av.length) });
    return h + rappelUrgent(); // la réponse d'abord, les démarches ensuite
  }
  function ligneP(x) {
    const fini = x.phase === "fini", badge = fini ? (x.e.statut === "Prévu" ? "Terminé, à mettre à jour" : "Effectué") : x.phase === "encours" ? (x.incertain ? "À confirmer" : "En cours") : x.incertain ? "À confirmer" : "";
    return `<button type="button" class="p-ligne ${x.incertain && !fini ? "incertain" : ""} ${fini ? "fini" : ""}" data-edit="${esc(x.e.id)}"><b>${heuresDe(x)}</b>${finLendemain(x) ? `<small>${finLendemain(x)}</small>` : ""}
      <span>${esc(x.e.lieu || "Lieu non noté")}${x.duree ? ` · ${C.fmtH(x.duree)}` : ""}</span>${badge || x.notes.length ? `<span class="badges">${badge ? `<span class="badge ${x.incertain && !fini ? "prevu" : fini ? "gris" : "paye"}">${badge}</span>` : ""}${x.notes.map((t) => `<span class="badge alerte">${esc(t)}</span>`).join("")}</span>` : ""}</button>`;
  }
  // Ce que le travail prévu devrait rapporter, par mois de paie (estimation, jamais utilisée pour la déclaration)
  let cachePrev = { cle: "", l: [] };
  function paiesAVenir() {
    const cle = `${gen}|${C.todayIso()}`;
    if (cachePrev.cle !== cle) cachePrev = { cle, l: Paie.prevision(state).filter((u) => !u.reel) };
    const l = cachePrev.l; if (!l.length) return "";
    const parMois = new Map(); for (const u of l) parMois.set(u.paiement, [...(parMois.get(u.paiement) || []), u]);
    const E = C.fmtEur;
    return pli("plan-argent", "Ce que le travail prévu devrait rapporter", [...parMois.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mk, us]) => {
      const net = us.reduce((t, u) => t + (u.netPaye || 0), 0), sansNet = us.some((u) => u.netPaye == null);
      return `<div class="p-jourbloc"><h4>Paie de ${nomMois(mk)}${us.some((u) => u.paieAConfirmer) ? " (date à confirmer)" : ""}</h4>${us.map((u) => `<p><b>${esc(u.nom)}</b>, ${esc(u.titre)}, ${dates(u)} : ${C.fmtH(u.heures)}${u.heures > u.heuresPrevues ? ` dont ${C.fmtH(u.heuresPrevues)} prévues` : ""}${u.incertaines ? ` (${C.fmtH(u.incertaines)} à confirmer)` : ""}<br>≈ <strong>${E(u.brut)} brut</strong>${u.netPaye != null ? `, soit ≈ <strong>${E(u.netPaye)} net</strong>` : ""}${u.profil ? "" : " · taux habituel"}</p>${u.alertes.length ? `<ul class="al">${u.alertes.map((a) => `<li><b>À vérifier :</b> ${esc(a.t)}</li>`).join("")}</ul>` : ""}${u.sansHeures ? `<p class="aide">${u.sansHeures} jour(s) sans horaire comptent 0 h.</p>` : ""}`).join("")}
        ${us.length > 1 ? `<p>Total : ≈ ${E(net)} net${sansNet ? " sans compter un autre employeur" : ""}.</p>` : ""}</div>`;
    }).join("") + `<p class="aide">Estimations avec vos règles de paie, en comptant le travail prévu comme fait. Elles comprennent la prime de fin de contrat et les congés payés. Elles ne tiennent pas compte des heures de nuit, de la mutuelle ni d'un changement de taux d'impôt. Le bulletin fait foi.</p>`,
      { info: `≈ ${E(l.reduce((t, u) => t + (u.netPaye || 0), 0))} net` });
  }
  function planBas(p) {
    const jours = p.jours(7 * ui.semaines - (C.weekday(p.today) - 1)), lundi = C.mondayOf(p.today); // semaines entières, du lundi au dimanche
    let h = `<h2 class="sous-titre">Planning jour par jour</h2>`;
    for (let i = 0; i < jours.length;) {
      const l0 = C.mondayOf(jours[i].date), sem = []; while (i < jours.length && C.mondayOf(jours[i].date) === l0) sem.push(jours[i++]);
      const n = (C.dayNum(l0) - C.dayNum(lundi)) / 7, av = sem.flatMap((j) => j.creneaux).filter((x) => x.phase !== "fini"), sur = av.filter((x) => !x.incertain), inc = av.length - sur.length, sansH = sur.filter((x) => !x.duree).length;
      const titre = n === 0 ? "Cette semaine" : n === 1 ? "Semaine prochaine" : `Semaine du ${jourCourt(l0)} ${C.MOIS[+l0.slice(5, 7) - 1].toLowerCase()}`;
      const somme = sur.reduce((t, x) => t + x.duree, 0);
      h += `<section class="carte p-sem"><h3>${titre}</h3><p class="aide">${sur.length ? `${sur.length} remplacement${sur.length > 1 ? "s" : ""} ${n === 0 ? "en cours ou à venir" : `prévu${sur.length > 1 ? "s" : ""}`}${somme ? ` · ${C.fmtH(somme)}` : ""}${sansH ? ` · ${sansH} sans durée` : ""}` : n === 0 ? "Aucun autre remplacement certain" : "Aucun remplacement certain"}${inc ? ` · ${inc} à confirmer` : ""}</p>`;
      let vides = [];
      const vider = () => {
        if (!vides.length) return;
        const a = vides[0], b = vides[vides.length - 1], txt = a.date === b.date ? jourCourt(a.date) : `${jourCourt(a.date)} → ${jourCourt(b.date)}`;
        h += `<p class="p-vide"><b>${txt}</b> : ${a.indispo ? `indisponible${a.indispo.motif ? ` (${esc(a.indispo.motif)})` : ""}` : a.contrat ? "<strong>contrat noté, horaires à ajouter</strong>" : "rien de noté"}</p>`; vides = [];
      };
      const cle = (j) => (j.indispo ? `i${j.indispo.du}` : j.contrat ? `c${j.contrat.id}` : "");
      for (const j of sem) {
        const ferie = j.type.type === "Férié";
        if (!j.creneaux.length && !j.finNuit.length && !j.annules.length && !ferie) { if (vides.length && cle(vides[0]) !== cle(j)) vider(); vides.push(j); continue; }
        vider();
        const q = Planning.quand(j.date, p.today);
        h += `<div class="p-jourbloc"><h4>${q ? `${q}, ` : ""}${C.dateLongue(j.date)}${ferie ? ` <span class="badge fer">${esc(j.type.nom)}</span>` : ""}</h4>
          ${j.indispo ? `<p class="p-vide">Indisponible${j.indispo.motif ? ` (${esc(j.indispo.motif)})` : ""}</p>` : ""}
          ${j.finNuit.map((x) => `<p class="p-vide">Fin de nuit à <b>${C.hm(x.plage.fin % 1440)}</b> · ${esc(x.e.lieu || "Lieu non noté")}${x.incertain ? " (à confirmer)" : ""}</p>`).join("")}
          ${j.creneaux.map(ligneP).join("")}
          ${j.annules.map((e) => `<p class="p-vide">Annulé : <s>${e.mode === "horaires" && e.debut ? `${esc(e.debut)} → ${esc(e.fin)} · ` : ""}${esc(e.lieu || "Lieu non noté")}</s></p>`).join("")}
          ${!j.creneaux.length && !j.finNuit.length && !j.indispo ? `<p class="p-vide">${j.contrat ? "<strong>Contrat noté, horaires à ajouter</strong>" : j.annules.length ? "Rien d'autre de noté" : "Rien de noté"}</p>` : ""}</div>`;
      }
      vider();
      h += "</section>";
    }
    h += paiesAVenir();
    const loin = jours.length ? p.apres(jours[jours.length - 1].date) : [];
    if (loin.length) h += `<p class="aide centre">${loin.length} remplacement${loin.length > 1 ? "s" : ""} plus tard. Le premier est ${C.dateLongue(loin[0].date)}${loin[0].incertain ? " (à confirmer)" : ""}.</p>`;
    h += `<button type="button" class="btn sec plein" data-act="planPlus">Voir 4 semaines de plus</button>
      <button type="button" class="btn sec plein" data-act="planMois">Voir le calendrier du mois</button>
      <p class="aide centre">« Rien de noté » ne veut pas forcément dire que vous êtes libre. Le planning utilise vos saisies et l'heure de cet appareil.</p>`;
    return h;
  }
  function vuePlanning() {
    const p = Planning.construire(state);
    return `<div id="plan-haut">${planHaut(p)}</div><div id="plan-bas">${planBas(p)}</div>`;
  }
  // L'heure avance : on ne remplace que ce qui a changé, sans déplacer l'écran ni perdre le curseur
  function actualiserPlanning() {
    if (document.hidden || ui.vue !== "planning" || verrouille || modalResolve || appuye || !$("#plan-haut")) return;
    const p = Planning.construire(state);
    for (const [id, html] of [["plan-haut", planHaut(p)], ["plan-bas", planBas(p)]]) {
      const z = document.getElementById(id), t = document.createElement("div"); t.innerHTML = html;
      if (z.innerHTML === t.innerHTML) continue;
      const a = document.activeElement, sig = a && z.contains(a) ? signature(a) : null;
      z.innerHTML = html; if (sig) refocaliser(sig);
    }
  }
  function changerStatut(id, label, faire, texte) {
    const e = state.entries.find((x) => x.id === id); if (!e) { render(); return; }
    snapshot(label); faire(e); e.updatedAt = Date.now(); save(); render(); toast(texte, true);
  }

  // ------------------------------------------------------------ écran Saisir
  function seg(name, options, val, cls, nom) {
    const i = Math.max(0, options.findIndex(([v]) => String(v) === String(val)));
    return `<div class="seg ${cls || ""}" role="radiogroup" aria-label="${esc(nom)}">${options.map(([v, l], k) =>
      `<button type="button" role="radio" tabindex="${k === i ? 0 : -1}" aria-checked="${String(v) === String(val)}" data-seg="${name}" data-val="${esc(v)}">${l}</button>`).join("")}</div>`;
  }
  const premiereVisite = () => !state.prefs.accueilVu && !state.entries.length && !state.paie.contrats.length && !state.paie.profil.actif && !state.lieux.length;
  async function accueil() {
    const r = await modal({ titre: "Pour commencer", html: `
      <p class="aide">Vous pourrez modifier ces réponses dans Réglages.</p>
      ${champM("a-lieu", "1. Pour qui travaillez-vous ?", state.prefs.lieu || "", "text", 'autocomplete="off" placeholder="Nom de l\'employeur (facultatif)"')}
      <fieldset class="choix"><legend>2. Avez-vous un bulletin de paie récent ?</legend>
        <label class="bascule"><input type="radio" name="a-b" id="a-bo"><span>Oui, je veux l'utiliser pour estimer ma paie</span></label>
        <label class="bascule"><input type="radio" name="a-b" id="a-bn" checked><span>Non, ou plus tard</span></label></fieldset>
      <fieldset class="choix"><legend>3. Devez-vous vous actualiser chaque mois sur France Travail ?</legend>
        <label class="bascule"><input type="radio" name="a-f" id="a-fo" ${state.prefs.inscrit !== false ? "checked" : ""}><span>Oui</span></label>
        <label class="bascule"><input type="radio" name="a-f" id="a-fn" ${state.prefs.inscrit === false ? "checked" : ""}><span>Non</span></label></fieldset>
      ${champM("a-aj", "Allocation chômage (ARE) pour un jour, en euros (facultatif)", state.paie.are.aj || "", "", "", "are")}`,
      boutons: [["ok", "Terminer", "prim"], ["non", "Annuler", "sec"]],
      lire: () => ({ lieu: val("a-lieu"), bulletin: val("a-bo"), inscrit: val("a-fo"), aj: val("a-aj") }),
      valider: (v) => { const n = parseNum(v.aj) || 0;
        if (Number.isNaN(parseNum(v.aj)) || n < 0) return [{ id: "a-aj", t: "Indiquez un montant, par exemple 45,50." }];
        const e = Paie.controleAre({ aj: n }).erreur; return e ? [{ id: "a-aj", t: e }] : []; } });
    if (!r || r.action !== "ok") return;
    const v = r.valeurs, aj = parseNum(v.aj) || 0, neuf = !saisieModifiee();
    if (aj > Paie.ARE_CONFIRMER && !(await confirmerAre(aj))) { toast("ARE non enregistrée. Vous pourrez l'ajouter dans Réglages."); } else if (aj) state.paie.are.aj = aj;
    state.prefs = { ...state.prefs, accueilVu: true, inscrit: v.inscrit, ...(v.lieu ? { lieu: v.lieu } : {}) };
    save(); if (neuf) poser(nouveauBrouillon());
    render(); window.scrollTo(0, 0);
    if (v.bulletin) await assistantBulletin(v.lieu); else toast("C'est prêt. Vous pouvez noter votre premier remplacement.");
  }
  async function confirmerAre(v) {
    return (await modal({ titre: "Est-ce bien pour un seul jour ?", html: `<p>${C.fmtEur(v)} par jour donnerait <strong>${C.fmtEur(v * 30)}</strong> pour 30 jours sans travail. Vérifiez votre notification de droits.</p>`, boutons: [["ok", "Oui, c'est pour un jour", "sec"], ["non", "Non, corriger", "prim"]] })) === "ok";
  }
  const noteMois = () => (+C.todayIso().slice(8) <= 15 && ui.paie === Paie.decaler(C.todayIso().slice(0, 7), -1) && ui.moisMode === "mois" ? `<p class="aide centre">Jusqu'au 15, l'appli ouvre le mois précédent, car c'est celui à déclarer.</p>` : "");
  function vueSaisir() {
    const d = draft, t = C.todayIso();
    const lieux = [...new Set([...state.lieux.map((l) => l.nom), ...state.entries.slice().reverse().map((e) => e.lieu)].filter(Boolean))].slice(0, 40);
    const pauses = [[0, "Aucune"], [15, "15 min"], [30, "30 min"], [45, "45 min"], [60, "1 h"], ["autre", "Autre"]];
    const pauseVal = d.pauseAutre ? "autre" : d.pause;
    const JS = ["L", "M", "M", "J", "V", "S", "D"];
    const der = ui.derniere && !d.id && !saisieModifiee() ? ui.derniere : null;
    return `
    ${premiereVisite() ? `<section class="etat accueil"><h2>Bienvenue</h2><p>Notez vos remplacements pour suivre vos heures et préparer votre fin de mois.</p>
      <p>Vos données restent sur cet appareil. L'appli n'envoie rien à France Travail ni à votre employeur. Pensez à faire des sauvegardes.</p>
      <button type="button" class="btn prim plein" data-act="accueil">Commencer (3 questions)</button><button type="button" class="btn sec plein" data-act="accueilPasser">Passer</button></section>` : ""}
    ${ui.repris && saisieModifiee() ? `<div class="bandeau">Votre saisie non enregistrée a été retrouvée. <button class="lien" data-act="abandon">Effacer la saisie</button></div>` : ""}
    ${der ? `<section class="etat ok"><h2>Enregistré</h2><p>${esc(der.texte)}</p><div class="u-act"><button type="button" class="chip" data-act="encore" data-val="${der.date}">Même jour</button><button type="button" class="chip" data-act="encore" data-val="${C.addDays(der.date, 1)}">Jour suivant</button><button type="button" class="chip" data-act="aller" data-val="${der.prevu ? "planning" : "journal"}">${der.prevu ? "Voir le planning" : "Voir le journal"}</button></div></section>` : ""}
    ${d.id ? `<div class="bandeau info">Vous modifiez une intervention enregistrée. <button class="lien" data-act="abandon">Abandonner</button></div>` : ""}
    <section class="carte">
      <h2>Quand</h2>
      <label class="champ"><span>Date</span><input type="date" data-f="date" value="${esc(d.date)}" required></label>
      <div class="chips">
        <button type="button" class="chip" data-act="jour" data-val="0">Aujourd'hui</button>
        <button type="button" class="chip" data-act="jour" data-val="-1">Hier</button>
        <button type="button" class="chip" data-act="jour" data-val="1">Demain</button>
      </div>
      <p id="typejour" class="typejour"></p>
      ${d.id ? "" : `<label class="bascule"><input type="checkbox" data-f="repeter" ${d.repeter ? "checked" : ""}><span>Plusieurs jours (une période)</span></label>`}
      ${d.repeter && !d.id ? `
        <label class="champ"><span>Jusqu'au</span><input type="date" data-f="au" value="${esc(d.au)}" min="${esc(d.date)}"></label>
        <div class="champ"><span>Jours de la semaine</span>
          <div class="jsem" role="group" aria-label="Jours de la semaine">${JS.map((l, i) => `<button type="button" aria-pressed="${d.joursSem[i]}" data-act="jsem" data-val="${i}" aria-label="${C.JOURS[i]}">${l}</button>`).join("")}</div>
          <div class="chips"><button type="button" class="chip" data-act="jsemPreset" data-val="1111100">Lun → ven</button><button type="button" class="chip" data-act="jsemPreset" data-val="1111110">Lun → sam</button><button type="button" class="chip" data-act="jsemPreset" data-val="1111111">Tous</button><button type="button" class="chip" data-act="jsemPreset" data-val="0000011">Week-ends</button></div>
        </div>
        <label class="bascule"><input type="checkbox" data-f="feries" ${d.feries ? "checked" : ""}><span>Inclure les jours fériés</span></label>
        ${state.indispo.length ? `<label class="bascule"><input type="checkbox" data-f="sauterIndispo" ${d.sauterIndispo ? "checked" : ""}><span>Sauter mes indisponibilités</span></label>` : ""}
        <p id="periode" class="aide"></p>` : ""}
    </section>

    <section class="carte">
      <h2>Où</h2>
      <label class="champ"><span>Lieu / employeur</span><input type="text" data-f="lieu" value="${esc(d.lieu)}" list="liste-lieux" autocomplete="off" enterkeyhint="next" placeholder="ex. École Jean-Moulin"></label>
      <datalist id="liste-lieux">${lieux.map((l) => `<option value="${esc(l)}">`).join("")}</datalist>
      <div id="champ-contrat"></div>
    </section>

    <section class="carte">
      <h2>Temps de travail</h2>
      ${seg("mode", [["horaires", "Horaires"], ["heures", "Nombre d'heures"], ["jour", "Journée"]], d.mode, "", "Façon de saisir le temps de travail")}
      ${d.mode === "horaires" ? `
        <div class="ligne2">
          <label class="champ"><span>Début</span><input type="time" data-f="debut" value="${esc(d.debut)}"></label>
          <label class="champ"><span>Fin</span><input type="time" data-f="fin" value="${esc(d.fin)}"></label>
        </div>
        <div class="champ"><span>Pause non payée</span>${seg("pause", pauses, pauseVal, "petit", "Pause non payée")}</div>
        ${d.pauseAutre ? `<label class="champ"><span>Pause en minutes</span><input type="text" inputmode="numeric" data-f="pause" value="${esc(d.pause)}"></label>` : ""}
      ` : ""}
      ${d.mode === "heures" ? `
        <label class="champ"><span>Nombre d'heures</span><input type="text" inputmode="decimal" data-f="heures" value="${esc(d.heures)}" placeholder="7h30 ou 7,5" autocomplete="off"></label>
        <div class="chips">${["3h30", "4h", "6h", "7h", "7h30", "8h", "10h", "12h"].map((h) => `<button type="button" class="chip" data-act="heures" data-val="${h}">${h.replace("h", " h ").trim()}</button>`).join("")}</div>
        <p id="heurescomprises" class="aide"></p>` : ""}
      ${d.mode === "jour" ? `<div class="champ"><span>Compter</span>${seg("jours", [[1, "1 jour"], [0.5, "½ journée"]], d.jours, "", "Nombre de jours à compter")}</div>
        <p class="aide">Pour un jour payé au forfait sans horaires connus.</p>` : `
        <div class="champ"><span>Compter comme</span>${seg("jours", [["auto", "Auto"], [1, "1 jour"], [0.5, "½ jour"], [0, "0"]], d.jours == null ? "auto" : d.jours, "petit", "Nombre de jours à compter")}</div>`}
    </section>

    <section class="carte">
      <h2>Statut</h2>
      ${seg("statut", [["Effectué", "Effectué"], ["Prévu", "Prévu"], ["Annulé", "Annulé"]], d.statut, "", "Statut de l'intervention")}
      <div id="champ-conf"><label class="bascule"><input type="checkbox" data-f="aConfirmer" ${d.aConfirmer ? "checked" : ""}><span>Pas encore confirmé par l'employeur</span></label>
      <p class="aide">Le planning l'affichera comme « à confirmer », et non comme un travail certain.</p></div>
    </section>

    <section class="carte">
      <button type="button" class="deplier" data-act="details" aria-expanded="${d.details}">Plus de détails <small>(personne, frais, paiement…)</small></button>
      ${d.details ? `
        <label class="champ"><span>Personne remplacée</span><input type="text" data-f="personne" value="${esc(d.personne)}" autocomplete="off"></label>
        <label class="champ"><span>Poste / motif</span><input type="text" data-f="motif" value="${esc(d.motif)}" autocomplete="off"></label>
        <div class="ligne2">
          <label class="champ"><span>Kilomètres</span><input type="text" inputmode="decimal" data-f="km" value="${esc(d.km)}"></label>
          <label class="champ"><span>Autres frais (€)</span><input type="text" inputmode="decimal" data-f="frais" value="${esc(d.frais)}"></label>
        </div>
        <label class="champ"><span>Taux horaire pour cette intervention (€/h)</span><input type="text" inputmode="decimal" data-f="taux" value="${esc(d.taux)}" placeholder="vide = taux habituel"></label>
        <label class="bascule"><input type="checkbox" data-f="paye" ${d.paye ? "checked" : ""}><span>Déjà payé</span></label>
        ${d.paye ? `<label class="champ"><span>Date du paiement</span><input type="date" data-f="datePaie" value="${esc(d.datePaie || t)}"></label>` : ""}
        <label class="champ"><span>Commentaire</span><textarea data-f="commentaire" rows="2">${esc(d.commentaire)}</textarea></label>` : ""}
    </section>

    <section class="carte" id="controle"></section>
    ${d.id ? `<div class="actions-sec">
      <button type="button" class="btn sec" data-act="dupliquer">Dupliquer</button>
      <button type="button" class="btn danger" data-act="supprimer">Supprimer</button></div>` : ""}
    <div class="espace-barre"></div>
    <div class="barre"><div id="resume" class="resume"></div><button type="button" class="btn prim" data-act="enregistrer" id="btn-enr">${d.id ? "Enregistrer la modification" : "Enregistrer"}</button></div>`;
  }

  // Liste des contrats de l'employeur saisi, reconstruite seulement si elle change
  function majContrat() {
    const z = $("#champ-contrat"); if (!z) return;
    const cle = Paie.employeur(state.paie, draft.lieu).cle, d = draft.date;
    const l = state.paie.contrats.filter((c) => c.id === draft.contratId || Paie.employeur(state.paie, c.lieu).cle === cle)
      .sort((a, b) => b.du.localeCompare(a.du)).filter((c, i) => i < 30 || c.id === draft.contratId || (d >= c.du && (!c.au || d <= c.au)));
    // aucun contrat pour ce jour : on peut le créer tout de suite, sans perdre la saisie
    const manque = draft.lieu.trim() && C.isIso(d) && !draft.contratId && draft.statut !== "Annulé" && (state.paie.profil.actif || state.prefs.inscrit !== false)
      && !l.some((c) => d >= c.du && (!c.au || d <= c.au));
    const sig = l.map((c) => c.id).join() + "|" + draft.contratId + "|" + manque;
    if (z.dataset.sig === sig) return;
    z.dataset.sig = sig;
    z.innerHTML = l.length ? `<label class="champ"><span>Contrat</span><select data-f="contratId"><option value="">Automatique, selon la date</option>${l.map((c) => `<option value="${esc(c.id)}" ${c.id === draft.contratId ? "selected" : ""}>${esc(Paie.libelle(c))} (${C.dateCourte(c.du).slice(0, 5)}${c.au ? " → " + C.dateCourte(c.au).slice(0, 5) : ", en cours"})</option>`).join("")}</select></label>` : "";
    if (manque) z.innerHTML += `<p class="aide">Aucun contrat n'est enregistré pour ce jour. Vous pouvez l'ajouter maintenant ou plus tard.</p><div class="avec-mot"><button type="button" class="btn sec plein" data-act="contratSaisie">Ajouter le contrat</button>${motBtn("contrat")}</div>`;
  }
  function majApercu() {
    if (ui.vue !== "saisir") return;
    majContrat();
    const s = state.settings, d = draft;
    const tj = $("#typejour");
    if (tj) {
      if (C.isIso(d.date)) {
        const t = C.typeJour(d.date, s);
        const maj = t.type === "Férié" ? s.majFer : t.type === "Dimanche" ? s.majDim : t.type === "Samedi" ? s.majSam : 0;
        const badge = t.type === "Semaine" ? "" : `<span class="badge ${t.type === "Férié" ? "fer" : "we"}">${t.type === "Férié" ? "Férié : " + esc(t.nom) : t.type}</span>`;
        tj.innerHTML = `${C.dateLongue(d.date)} ${badge}${maj ? ` <span class="aide">majoration ${Math.round(maj * 100)} %</span>` : ""}${C.isIndispo(state, d.date) ? ' <span class="badge gris">indisponible</span>' : ""}`;
      } else tj.textContent = "";
    }
    const a = apercu(), vierge = !saisieModifiee(); // rien de saisi : pas encore d'erreur à montrer en rouge
    const jourDeja = !a.jours && a.heures > 0 && a.deja.length > 0 && d.jours !== 0 && d.statut !== "Annulé";
    const per = $("#periode");
    if (per) per.innerHTML = a.dates.length ? `${a.dates.length} date${a.dates.length > 1 ? "s" : ""} : du ${C.dateCourte(a.dates[0])} au ${C.dateCourte(a.dates[a.dates.length - 1])}${a.deja.length ? ` · <strong>${a.deja.length} déjà saisie${a.deja.length > 1 ? "s" : ""}</strong>` : ""}` : "";
    const hc = $("#heurescomprises");
    if (hc) { const h = C.parseDuree(d.heures); hc.innerHTML = h == null ? "Exemples : 7h30 · 7:30 · 7,5 · 450min" : Number.isNaN(h) ? '<span class="rouge-txt">Illisible</span>' : `Compris : <strong>${C.fmtH(h)}</strong> (${C.fmtNb(h)} h)`; }
    const ctl = $("#controle");
    if (ctl) {
      let html = "";
      if (a.premier && !a.bloq.length) {
        const r = a.premier, p = r.m.plage;
        html += `<h2>Aperçu</h2><ul class="apercu">`;
        if (p) html += `<li>${C.hm(p.deb)} → ${C.hm(p.fin % 1440)}${p.lendemain ? " <strong>(le lendemain)</strong>" : ""}${+d.pause ? ` · pause ${d.pause} min` : ""}</li>`;
        html += `<li>${a.dates.length > 1 ? `${a.dates.length} dates · ` : ""}<strong>${C.fmtH(a.heures)}</strong>${a.nuit ? ` dont ${C.fmtH(a.nuit)} de nuit` : ""}</li>`;
        html += `<li>${d.statut === "Annulé" ? "Annulé : aucune heure ni jour compté" : jourDeja ? "Jour déjà compté avec une autre intervention" : `Jours comptés : <strong>${C.fmtNb(a.jours)}</strong>${a.prevus === a.dates.length ? " (prévus)" : ""}`}</li>`;
        if (a.prevus && a.prevus < a.dates.length) html += `<li>Statuts : <strong>${a.dates.length - a.prevus} effectué(s) et ${a.prevus} prévu(s)</strong>, selon la date et l'heure</li>`;
        if (!d.id && d.date === C.todayIso() && !p && d.statut === "Effectué") html += `<li><strong>Sans horaire, « Effectué » signifie que ce travail est terminé.</strong> S'il ne l'est pas, choisissez « Prévu ».</li>`;
        if (a.couvert) html += `<li>Ces heures sont déjà comprises dans vos bulletins. Elles ne sont pas comptées une deuxième fois.</li>`;
        else if (a.montant) html += `<li>Total brut ${a.bulletin ? "selon le bulletin" : "estimé"} : <strong>${C.fmtEur(a.montant)}</strong>${d.statut === "Effectué" ? `, dont <strong>${C.fmtEur(a.declarer)}</strong> à déclarer` : ""}</li>`;
        if (a.frais) html += `<li>Frais : ${C.fmtEur(a.frais)}</li>`;
        if (d.lieu.trim() && d.statut !== "Annulé") { const emp = Paie.employeur(state.paie, d.lieu); html += emp.profil ? `<li>Calculé avec les règles de <strong>${esc(state.paie.profil.nom || "votre employeur")}</strong>.</li>` : state.paie.profil.actif ? `<li>Calculé avec votre taux habituel, et non avec les règles de ${esc(state.paie.profil.nom || "votre profil")}. Si c'est le même employeur, ajoutez ce nom dans Réglages → Mon employeur et ma paie.</li>` : ""; }
        if (!a.montant && !a.couvert && d.statut !== "Annulé") html += `<li class="aide">Indiquez votre taux horaire dans Réglages pour voir les montants.</li>`;
        html += `</ul>`;
      }
      if (a.bloq.length) html += `<div class="boite ${vierge ? "info" : "rouge"}"><strong>${vierge ? "Pour enregistrer" : "À compléter"}</strong><ul>${a.bloq.map((x) => `<li>${d.date === "" && x.startsWith("Date manquante") ? "Choisissez la date." : esc(x)}</li>`).join("")}</ul></div>`;
      const av = [...a.alertes];
      if (a.deja.length && a.dates.length > 1) av.unshift(`${a.deja.length} date(s) de la période ont déjà une intervention.`);
      else if (a.deja.length) av.unshift("Il y a déjà une intervention ce jour-là.");
      if (av.length && !a.bloq.length) html += `<div class="boite orange"><strong>À vérifier</strong><ul>${av.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
      ctl.innerHTML = html;
      ctl.hidden = !html;
    }
    const res = $("#resume");
    if (res) res.innerHTML = a.bloq.length ? (vierge ? `<span class="aide">À remplir</span>` : `<span class="rouge-txt">À compléter</span>`) :
      `<strong>${C.fmtH(a.heures)}</strong> · ${jourDeja ? "jour déjà compté" : `${C.fmtNb(a.jours)} j`}${a.montant ? ` · ${C.fmtEur(a.montant)} brut` : ""}${a.dates.length > 1 ? `<br><small>${a.dates.length} dates</small>` : ""}`;
    const conf = $("#champ-conf"); if (conf) conf.hidden = !(d.statut === "Prévu" || a.prevus > 0);
    const btn = $("#btn-enr"); if (btn) btn.classList.toggle("inactif", a.bloq.length > 0);
    const barre = $(".barre"); if (barre) document.documentElement.style.setProperty("--barre-h", `${barre.offsetHeight}px`); // texte agrandi
    noter();
  }

  async function enregistrer() {
    recevoir();
    if (draft.id) { // modifiée ou supprimée ailleurs pendant la saisie ?
      const actuelle = state.entries.find((e) => e.id === draft.id);
      if (!actuelle || (actuelle.updatedAt || 0) !== (draft.vu || 0)) {
        const x = await modal({ titre: actuelle ? "Intervention modifiée ailleurs" : "Intervention supprimée ailleurs",
          html: `<p>${actuelle ? "Cette intervention a été modifiée dans une autre fenêtre pendant votre saisie." : "Cette intervention a été supprimée dans une autre fenêtre pendant votre saisie."}</p>`,
          boutons: [["ok", actuelle ? "Garder ma version" : "L'enregistrer quand même", "prim"], ...(actuelle ? [["autre", "Voir l'autre version", "sec"]] : []), ["non", "Revenir", "lien"]] });
        if (x === "autre") { const e = state.entries.find((z) => z.id === draft.id); if (e) { poser(brouillonDepuis(e)); render(); } return; }
        if (x !== "ok") return;
        const e = state.entries.find((z) => z.id === draft.id); draft.vu = e ? e.updatedAt || 0 : 0;
      }
    }
    const a = apercu();
    if (a.bloq.length) { await modal({ titre: "Impossible d'enregistrer", html: `<ul>${a.bloq.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`, boutons: [["ok", "Compris", "prim"]] }); return; }
    let dates = a.dates;
    if (!draft.id && a.deja.length && dates.length > 1) {
      const r = await modal({ titre: "Dates déjà saisies", html: `<p>${a.deja.length} des ${dates.length} dates ont déjà une intervention.</p>`,
        boutons: [["tout", "Les enregistrer quand même", "prim"], ["sauter", "Sauter ces dates", "sec"], ["non", "Revenir", "lien"]] });
      if (r === "non" || r == null) return;
      if (r === "sauter") dates = dates.filter((x) => !a.deja.includes(x));
      if (!dates.length) { toast("Rien à enregistrer : toutes les dates sont déjà saisies."); return; }
    }
    const av = a.alertes.filter((x) => !(a.deja.length && x.startsWith("Doublon") && dates.length > 1));
    if (a.deja.length === 1 && dates.length === 1) av.unshift("Il y a déjà une intervention ce jour-là.");
    if (av.length) {
      const r = await modal({ titre: "À vérifier", html: `<ul>${av.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`, boutons: [["ok", "Enregistrer quand même", "prim"], ["non", "Revenir", "sec"]] });
      if (r !== "ok") return;
    }
    if (!draft.id && dates.length > 1) {
      const r = await modal({ titre: "Confirmer", html: `<p>Créer <strong>${dates.length} interventions</strong>, du ${C.dateLongue(dates[0])} au ${C.dateLongue(dates[dates.length - 1])} ?</p>`, boutons: [["ok", "Créer", "prim"], ["non", "Revenir", "sec"]] });
      if (r !== "ok") return;
    }
    snapshot(draft.id ? "modification" : "ajout");
    if (draft.id) {
      const i = state.entries.findIndex((e) => e.id === draft.id);
      const e = entreeDepuis(draft, draft.date, draft.id);
      if (i >= 0) state.entries[i] = e; else state.entries.push(e);
    } else {
      for (const dt of dates) state.entries.push(entreeDepuis(draft, dt));
    }
    state.prefs = { ...state.prefs, lieu: draft.lieu.trim(), mode: draft.mode, debut: draft.debut, fin: draft.fin, pause: Number(draft.pause) || 0 };
    save();
    const n = draft.id ? 1 : dates.length, modif = !!draft.id, fin = dates[dates.length - 1] || draft.date;
    const texte = n > 1 ? `${n} interventions, du ${C.dateCourte(dates[0])} au ${C.dateCourte(fin)}` : `${draft.lieu.trim() || "Intervention"}, ${C.dateLongue(fin)}`;
    const aPrevu = state.entries.some((e) => dates.includes(e.date) && e.statut === "Prévu");
    // date vide : on ne peut pas enregistrer deux fois le même jour sans le vouloir
    poser(nouveauBrouillon("")); noterMaintenant(); ui.repris = false;
    ui.derniere = { date: fin, texte, prevu: aPrevu };
    render(); window.scrollTo(0, 0);
    toast(modif ? "Modification enregistrée." : n > 1 ? `${n} interventions enregistrées.` : "Intervention enregistrée.", true);
  }

  // ------------------------------------------------------------ écran Journal
  function texteMontant(r) {
    const e = r.e, l = [];
    if (r.couvert) l.push("Déjà compris dans les bulletins");
    else if (r.montant) l.push(`Total brut${r.source === "bulletin" ? " (bulletin)" : " estimé"} : ${C.fmtEur(r.montant)}${e.statut === "Effectué" ? `, dont ${C.fmtEur(r.declarer)} à déclarer` : ""}`);
    else if (e.statut === "Effectué") l.push("Montant à compléter");
    if (r.frais) l.push(`Frais : ${C.fmtEur(r.frais)}`);
    return l.length ? `<small class="montants">${l.join(" · ")}</small>` : "";
  }
  function ligneEntree(r) {
    const e = r.e, p = r.m.plage;
    const temps = e.mode === "horaires" && p ? `${C.hm(p.deb)}–${C.hm(p.fin % 1440)}${p.lendemain ? " (+1)" : ""}${+e.pause ? ` · pause ${e.pause} min` : ""}`
      : e.mode === "heures" ? "heures saisies" : "journée";
    const badges = [
      r.type !== "Semaine" ? `<span class="badge ${r.type === "Férié" ? "fer" : "we"}">${r.type === "Férié" ? esc(r.ferie) : r.type}</span>` : "",
      r.m.nuit ? `<span class="badge nuit">${ico("lune")}nuit</span>` : "",
      e.statut !== "Effectué" ? `<span class="badge ${e.statut === "Prévu" ? "prevu" : "annule"}">${e.statut === "Prévu" && e.aConfirmer ? "À confirmer" : e.statut}</span>` : "",
      e.statut === "Effectué" && (e.paye || r.payeBulletin) ? `<span class="badge paye">payé</span>` : "",
      r.alertes.length ? `<span class="badge alerte" title="${esc(r.alertes.join(" "))}">${ico("alerte")}${r.alertes.length}</span>` : "",
    ].join("");
    const [y, m, dd] = e.date.split("-");
    const droite = r.m.dur ? C.fmtH(r.m.dur) : r.jours || r.joursPrevus ? C.fmtJ(r.jours || r.joursPrevus) : "";
    return `<button type="button" class="entree ${e.statut === "Annulé" ? "barre-txt" : ""}" data-edit="${esc(e.id)}">
      <span class="quand"><b>${+dd}</b><small>${C.JOURS_COURTS[C.weekday(e.date) - 1]}</small></span>
      <span class="quoi"><span class="lieu">${esc(e.lieu || "(sans lieu)")}</span><small>${temps}</small><span class="badges">${badges}</span></span>
      <span class="combien"><b>${droite}</b></span>${texteMontant(r)}</button>`;
  }
  function vueJournal() {
    const calc = calculer(state);
    const t = C.todayIso();
    const q = ui.recherche.trim().toLowerCase();
    let list = Object.values(calc.res);
    const f = ui.filtre;
    if (f === "mois") list = list.filter((r) => r.e.date.startsWith(t.slice(0, 7)));
    if (f === "nonpaye") list = list.filter((r) => r.e.statut === "Effectué" && !r.e.paye && !r.payeBulletin);
    if (f === "prevu") list = list.filter((r) => r.e.statut === "Prévu");
    if (f === "alerte") list = list.filter((r) => r.alertes.length);
    if (q) list = list.filter((r) => [r.e.lieu, r.e.personne, r.e.motif, r.e.commentaire].join(" ").toLowerCase().includes(q));
    list.sort((a, b) => (b.e.date + (b.e.debut || "")).localeCompare(a.e.date + (a.e.debut || "")));
    const groupes = {};
    for (const r of list) (groupes[r.e.date.slice(0, 7)] = groupes[r.e.date.slice(0, 7)] || []).push(r);
    const filtres = [["tout", "Tout"], ["mois", "Ce mois"], ["nonpaye", "Non payés"], ["prevu", "Prévus"], ["alerte", "Alertes"]];
    let html = `<div class="filtres">${filtres.map(([k, l]) => `<button type="button" class="chip" aria-pressed="${ui.filtre === k}" data-act="filtre" data-val="${k}">${l}</button>`).join("")}</div>
      <input type="search" class="recherche" placeholder="Rechercher un lieu, une personne…" value="${esc(ui.recherche)}" data-f="recherche" aria-label="Rechercher">`;
    if (!state.entries.length) return html + `<div class="vide"><p>Aucune intervention pour l'instant.</p><button type="button" class="btn prim" data-act="aller" data-val="saisir">Saisir la première</button></div>`;
    if (!list.length) return html + `<div class="vide"><p>Rien ne correspond à ce filtre.</p></div>`;
    for (const [mk, rs] of Object.entries(groupes)) {
      const [y, m] = mk.split("-").map(Number);
      const h = rs.filter((r) => r.e.statut === "Effectué").reduce((s, r) => s + r.m.dur, 0);
      html += `<h3 class="mois-titre"><span>${C.MOIS[m - 1]} ${y}</span><small>${C.fmtH(h)} saisies</small></h3><div class="liste">${rs.map(ligneEntree).join("")}</div>`;
    }
    return html;
  }

  // ------------------------------------------------------------ écran Synthèse
  function tuile(lab, val, cls) { return `<div class="tuile ${cls || ""}"><small>${lab}</small><b>${val}</b></div>`; }
  const nPoints = (n) => `${n} point${n > 1 ? "s" : ""}`;
  function tuilesTotaux(z, t) {
    const p = z.provisoire ? " (provisoire)" : "";
    return `<div class="tuiles">${tuile("Heures" + p, C.fmtH(z.heures))}${tuile("Jours saisis", C.fmtNb(t.jours))}${tuile("Total brut, frais compris" + p, C.fmtEur(z.total))}${tuile("Pas encore payé (brut)" + p, C.fmtEur(z.reste), z.reste > 0.004 ? "du" : "")}</div>`;
  }
  // Mêmes totaux que l'onglet Paie ; on explique tout écart avec le calendrier
  function noteTotaux(z, t, mk) {
    let h = "";
    if (z.provisoire) h += `<div class="boite orange sous">Des points sont à corriger : ${mk ? "ces totaux sont provisoires" : "les mois marqués * sont provisoires"}.${mk ? ` <button class="lien" data-act="voirPaie" data-val="${mk}">Voir les points</button>` : ""}</div>`;
    if (Math.abs(z.heures - t.heures) > 0.01) h += `<p class="aide sous">Le total est de <strong>${C.fmtNb(z.heures)} h</strong>, et vos saisies par jour de <strong>${C.fmtNb(t.heures)} h</strong>. Le total utilise vos bulletins et compte les heures après minuit au lendemain. Le calendrier, les jours et les semaines utilisent vos saisies.</p>`;
    return h;
  }
  function vueMois() {
    const calc = calculer(state), s = calc.settings, y = ui.y, m = ui.m;
    const tete = `<div class="mois-nav">
        <button type="button" class="rond" data-act="moisPrec" aria-label="Précédent">${ico("gauche")}</button>
        <strong>${ui.moisMode === "mois" ? `${C.MOIS[m - 1]} ${y}` : `Année ${y}`}</strong>
        <button type="button" class="rond" data-act="moisSuiv" aria-label="Suivant">${ico("droite")}</button></div>
      ${seg("moisMode", [["mois", "Mois"], ["annee", "Année"]], ui.moisMode, "", "Période affichée")}${noteMois()}`;
    if (ui.moisMode === "annee") return tete + vueAnnee(calc, y);
    const t = C.syntheseMois(calc, y, m), mk = `${y}-${C.pad(m)}`, z = Paie.totaux(state, calc, mk), b = Paie.bilan(state, mk);
    const ouv = C.joursOuvres(y, m, s, state);
    let html = tete + tuilesTotaux(z, t) + noteTotaux(z, t, mk);
    // calendrier
    const first = `${y}-${C.pad(m)}-01`, decal = C.weekday(first) - 1, nb = C.daysInMonth(y, m), today = C.todayIso();
    html += `<div class="cal"><div class="cal-tete">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<span>${x}</span>`).join("")}</div><div class="cal-grille">`;
    for (let i = 0; i < decal; i++) html += `<span class="vide-j"></span>`;
    for (let d = 1; d <= nb; d++) {
      const iso = `${y}-${C.pad(m)}-${C.pad(d)}`, j = calc.jours[iso], tj = C.typeJour(iso, s);
      const annule = Object.values(calc.res).some((r) => r.e.date === iso && r.e.statut === "Annulé");
      let contenu = "", cls = [];
      if (j && (j.heures > 0 || j.jours > 0)) { cls.push("fait"); contenu = j.heures > 0 ? C.fmtNb(j.heures, 1).replace(",0", "") + " h" : C.fmtJ(j.jours); }
      else if (j && (j.heuresPrevues > 0 || j.joursPrevus > 0)) { cls.push("prevu"); contenu = state.entries.some((e) => e.date === iso && e.statut === "Prévu" && !e.aConfirmer) ? "prévu" : "prévu ?"; }
      else if (annule) { cls.push("annule"); contenu = "annulé"; }
      if (tj.type === "Férié") cls.push("fer"); else if (tj.type !== "Semaine") cls.push("we");
      if (C.isIndispo(state, iso)) cls.push("indispo");
      if (iso === today) cls.push("auj");
      const al = Object.values(calc.res).some((r) => r.e.date === iso && r.alertes.length), abs = C.isIndispo(state, iso);
      html += `<button type="button" class="jour ${cls.join(" ")}" data-act="jourCal" data-val="${iso}" aria-label="${C.dateLongue(iso)}${tj.nom ? ", " + esc(tj.nom) : ""}${contenu ? ", " + contenu : ""}${abs ? ", indisponible" : ""}${al ? ", à vérifier" : ""}">
        <span class="num">${d}</span><span class="val">${contenu}</span>${al ? '<span class="pt" aria-hidden="true">!</span>' : ""}</button>`;
    }
    html += `</div><p class="legende"><span class="l fait"></span>remplacé <span class="l prevu"></span>prévu (? = à confirmer) <span class="l fer"></span>férié <span class="l we"></span>week-end <span class="l indispo"></span>indisponible <b class="l-pt">!</b>à vérifier</p></div>`;
    // détails
    const det = [
      ["Jours en semaine", C.fmtNb(t.joursSem)], ["Jours le samedi", `${C.fmtNb(t.joursSam)} (${C.fmtH(t.hSam)})`],
      ["Jours le dimanche", `${C.fmtNb(t.joursDim)} (${C.fmtH(t.hDim)})`], ["Jours fériés", `${C.fmtNb(t.joursFer)} (${C.fmtH(t.hFer)})`],
      ["Heures de nuit", C.fmtH(t.nuit)], ["Interventions effectuées", t.interventions],
      ["Moyenne par jour travaillé", t.joursAvecHeures ? C.fmtH(t.heures / t.joursAvecHeures) : "–"],
      ["Jours ouvrés du mois", `${ouv.ouvres}${ouv.dispo !== ouv.ouvres ? ` (${ouv.dispo} disponibles)` : ""}`],
      ["Taux d'occupation (lun-ven)", ouv.dispo ? Math.round((t.joursSem / ouv.dispo) * 100) + " %" : "–"],
      ["Prévu à venir", t.prevuesH || t.prevuesJ ? `${C.fmtH(t.prevuesH)} · ${C.fmtNb(t.prevuesJ)} j` : "–"],
      ["Annulations", t.annulees || "–"], ["Total brut, avant cotisations", C.fmtEur(z.brut)],
      ["dont à déclarer à France Travail", b.pret ? C.fmtEur(z.declarer) : b.etat === "vide" ? "–" : "pas encore prêt"], ["Frais", C.fmtEur(z.frais)],
      ["Déjà payé (brut, frais compris)", C.fmtEur(z.paye)],
    ];
    const aPayer = nonPayees(calc, mk);
    html += `<section class="carte"><h2>Détail du mois</h2><dl class="det">${det.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
      <button type="button" class="btn sec plein" data-act="voirPaie" data-val="${mk}">Voir ce qui est à déclarer</button>
      ${aPayer.length ? `<button type="button" class="btn sec plein" data-act="payerMois">Marquer comme payé…</button>` : z.reste > 0.004 ? `<p class="aide">Pour indiquer qu'un bulletin est payé, ajoutez son net payé dans l'onglet Paie.</p>` : ""}</section>`;
    const sem = C.semaines(calc, y, m).filter((w) => w.heures || w.prevues);
    if (sem.length) html += `<section class="carte"><h2>Par semaine (saisies par jour)</h2><div class="semaines">${sem.map((w) => `<div class="sem ${w.alertes.length ? "a" : ""}">
        <span>du ${C.dateCourte(w.lundi).slice(0, 5)} au ${C.dateCourte(w.dimanche).slice(0, 5)}</span><b>${C.fmtH(w.heures)}</b>
        ${w.alertes.map((a) => `<small>${esc(a)}</small>`).join("")}</div>`).join("")}</div></section>`;
    if (z.employeurs.length) html += tableLieux(z.employeurs);
    return html;
  }
  function tableLieux(pl) {
    return `<section class="carte"><h2>Par employeur</h2><div class="defile" tabindex="0" role="region" aria-label="Tableau"><table class="tab"><thead><tr><th>Employeur</th><th>Heures</th><th>Jours saisis</th><th>Brut + frais</th><th>Pas payé</th></tr></thead><tbody>
      ${pl.map((l) => `<tr><td>${esc(l.lieu)}</td><td>${C.fmtNb(l.heures)}</td><td>${C.fmtNb(l.jours)}</td><td>${C.fmtEur(l.total)}</td><td class="${l.reste > 0.004 ? "du" : ""}">${C.fmtEur(l.reste)}</td></tr>`).join("")}</tbody></table></div></section>`;
  }
  function vueAnnee(calc, y) {
    const t = C.syntheseAnnee(calc, y), z = Paie.totaux(state, calc, `${y}-`);
    let html = tuilesTotaux(z, t) + noteTotaux(z, t);
    html += `<section class="carte"><h2>Mois par mois</h2><div class="defile" tabindex="0" role="region" aria-label="Tableau"><table class="tab clic"><thead><tr><th>Mois</th><th>Heures</th><th>Jours saisis</th><th>Brut + frais</th><th>Pas payé</th></tr></thead><tbody>`;
    for (let m = 1; m <= 12; m++) {
      const x = Paie.totaux(state, calc, `${y}-${C.pad(m)}`), j = C.syntheseMois(calc, y, m).jours;
      html += `<tr data-act="versMois" data-val="${m}"><td><button type="button" class="lien" data-act="versMois" data-val="${m}">${C.MOIS[m - 1]}${x.provisoire ? " *" : ""}</button></td><td>${x.heures ? C.fmtNb(x.heures) : "–"}</td><td>${j ? C.fmtNb(j) : "–"}</td><td>${x.total ? C.fmtEur(x.total) : "–"}</td><td class="${x.reste > 0.004 ? "du" : ""}">${x.reste > 0.004 ? C.fmtEur(x.reste) : "–"}</td></tr>`;
    }
    html += `<tr class="tot"><td>Total</td><td>${C.fmtNb(z.heures)}</td><td>${C.fmtNb(t.jours)}</td><td>${C.fmtEur(z.total)}</td><td>${C.fmtEur(z.reste)}</td></tr></tbody></table></div></section>`;
    const det = [["dont samedis", `${C.fmtNb(t.joursSam)} j · ${C.fmtH(t.hSam)}`], ["dont dimanches", `${C.fmtNb(t.joursDim)} j · ${C.fmtH(t.hDim)}`],
      ["dont jours fériés", `${C.fmtNb(t.joursFer)} j · ${C.fmtH(t.hFer)}`], ["Heures de nuit", C.fmtH(t.nuit)], ["Total brut, avant cotisations", C.fmtEur(z.brut)], ["Frais", C.fmtEur(z.frais)], ["Annulations", t.annulees || "–"]];
    html += `<section class="carte"><h2>Détail de l'année</h2><dl class="det">${det.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl></section>`;
    if (z.employeurs.length) html += tableLieux(z.employeurs);
    const autres = state.entries.filter((e) => !e.date.startsWith(y + "-")).length;
    if (autres) html += `<p class="aide centre">${autres} intervention(s) sur d'autres années : utilisez les flèches.</p>`;
    return html;
  }

  async function jourCalendrier(iso) {
    const calc = calculer(state);
    const rs = Object.values(calc.res).filter((r) => r.e.date === iso).sort((a, b) => (a.e.debut || "").localeCompare(b.e.debut || ""));
    const tj = C.typeJour(iso, state.settings);
    const r = await modal({
      titre: C.dateLongue(iso),
      html: `${tj.nom ? `<p><span class="badge fer">Férié : ${esc(tj.nom)}</span></p>` : tj.type !== "Semaine" ? `<p><span class="badge we">${tj.type}</span></p>` : ""}
        ${rs.length ? `<div class="liste">${rs.map(ligneEntree).join("")}</div>` : "<p>Aucune intervention ce jour.</p>"}`,
      boutons: [["ajouter", "Ajouter une intervention ce jour", "prim"], ["non", "Fermer", "sec"]],
    });
    if (r === "ajouter" && await remplacer(() => nouveauBrouillon(iso))) aller("saisir");
  }

  const nonPayees = (calc, pref) => Object.values(calc.res).filter((r) => r.e.date.startsWith(pref) && r.e.statut !== "Prévu" && !r.e.paye && (r.payeBulletin ? r.frais : r.total) > 0);
  async function payerMois() {
    const calc = calculer(state), y = ui.y, m = ui.m, pref = `${y}-${C.pad(m)}`;
    const cand = nonPayees(calc, pref);
    const lieux = [...new Set(cand.map((r) => (r.e.lieu || "").trim() || "(sans lieu)"))];
    const r = await modal({
      titre: `Paiement : ${C.MOIS[m - 1]} ${y}`,
      html: `<label class="champ"><span>Lieu</span><select id="m-lieu"><option value="*">Tous les lieux</option>${lieux.map((l) => `<option>${esc(l)}</option>`).join("")}</select></label>
        <label class="champ"><span>Date du paiement</span><input type="date" id="m-date" value="${C.todayIso()}"></label>
        <p class="aide">${cand.length} intervention(s) non payée(s) ce mois.</p>`,
      boutons: [["ok", "Marquer payé", "prim"], ["non", "Annuler", "sec"]],
      lire: () => ({ lieu: $("#m-lieu").value, date: $("#m-date").value }),
      valider: (v) => (C.isIso(v.date) ? [] : [{ id: "m-date", t: "Indiquez la date du paiement." }]),
    });
    if (!r || r.action !== "ok") return;
    const dp = r.valeurs.date;
    snapshot("paiement");
    let n = 0;
    for (const x of cand) if (r.valeurs.lieu === "*" || ((x.e.lieu || "").trim() || "(sans lieu)") === r.valeurs.lieu) {
      const e = state.entries.find((z) => z.id === x.e.id); if (!e) continue; e.paye = true; e.datePaie = dp; e.updatedAt = Date.now(); n++;
    }
    save(); render(); toast(`${n} intervention(s) marquée(s) payée(s).`, true);
  }

  // ------------------------------------------------------------ écran Paie
  const nomMois = (mk) => { const [y, m] = mk.split("-").map(Number); return `${C.MOIS[m - 1]} ${y}`; };
  const listeAlertes = (l) => l.length ? `<ul class="al">${l.map((a) => `<li class="${a.bloquant ? "bloq" : ""}"><b>${a.bloquant ? "À corriger" : "À vérifier"} :</b> ${esc(a.t)}</li>`).join("")}</ul>` : "";
  const dates = (u) => (u.du === u.au ? `le ${C.dateCourte(u.du)}` : `du ${C.dateCourte(u.du)} au ${C.dateCourte(u.au)}`);
  function texteEcart(e) {
    const f = (l) => `${l.nom}, ${dates(l)} : ${l.h} h et ${l.brut} €`;
    if (e.type === "manquant") return `Non déclaré : ${f(e.apres)}`;
    if (e.type === "en trop") return `Déclaré, mais absent maintenant : ${f(e.avant)}`;
    return `À corriger : ${f(e.avant)} déclarés, maintenant ${dates(e.apres)} : ${e.apres.h} h et ${e.apres.brut} €`;
  }
  function carteUnite(u) {
    const bloque = u.alertes.some((a) => a.bloquant), vide = `<span class="rouge-txt">à compléter</span>`;
    const h = u.heures > 0 ? Paie.ent(u.heures) : vide, brut = u.declarer > 0 ? `${C.fmtNb(Paie.ent(u.declarer))} €` : vide, pv = bloque ? " (provisoire)" : "";
    return `<div class="unite ${bloque ? "a" : ""}">
      <div class="u-tete"><span><b>${esc(u.nom)}</b><small>${esc(u.titre)}</small></span><span class="badge ${bloque ? "alerte" : u.estime ? "prevu" : "paye"}">${bloque ? "à corriger" : u.estime ? "estimé" : "bulletin"}</span></div>
      <div class="u-val ${bloque ? "prov" : ""}"><span><small>Période</small><b>${dates(u)}</b></span><span><small>Heures${pv}</small><b>${h}</b></span><span><small>Brut${pv}</small><b>${brut}</b></span></div>
      <p class="aide">${bloque ? "" : `Exact : ${C.fmtNb(u.heures)} h et ${C.fmtEur(u.declarer)}. `}Paie prévue : ${nomMois(u.paiement)}${u.paieAConfirmer ? ", <strong>date à confirmer</strong>" : ""}.</p>
      ${listeAlertes(u.alertes)}
      <div class="u-act">${u.contrat
        ? `<button type="button" class="chip" data-act="bulletin" data-val="${esc(u.key)}">${u.reel ? "Modifier le bulletin" : "Saisir le bulletin"}</button><button type="button" class="chip" data-act="contrat" data-val="${esc(u.contrat.id)}">Contrat</button>${u.multi && !u.reel ? `<button type="button" class="chip" data-act="moisPaie" data-val="${esc(u.key)}">${u.paieAConfirmer ? "Confirmer le mois de paie" : "Modifier le mois de paie"}</button>` : ""}`
        : `<button type="button" class="chip" data-act="contratDepuis" data-val="${esc(u.key)}">Ajouter le contrat</button>`}</div></div>`;
  }
  // État du mois : les chiffres à recopier n'apparaissent en grand que si tout est complet
  function carteEtat(b) {
    const n = b.points.length, t = b.total, M = nomMois(b.mk), D = C.dateCourte;
    const chiffres = (a, c) => `<div class="tuiles">${tuile(a, `${t.hSaisies} h`)}${tuile(c, `${C.fmtNb(t.saisi)} €`)}</div>`;
    const liste = n ? `<ul>${b.points.slice(0, 3).map((x) => `<li>${esc(x.t)}</li>`).join("")}${n > 3 ? `<li>et ${n - 3} autre(s)</li>` : ""}</ul><button type="button" class="btn sec plein" data-act="premierPoint">Voir le premier point</button>` : "";
    const verif = b.aVerifier ? ` Vérifiez aussi ${b.aVerifier > 1 ? `les ${b.aVerifier} remarques` : "la remarque"} de l'étape 1.` : "";
    const boite = (cls, titre, corps) => `<section class="etat ${cls}" id="etat"><h2>${titre}</h2>${corps}</section>`;
    if (b.etat === "encours") return boite("attente", "Mois non terminé : ne recopiez rien",
      `<p>${t.heures ? `${C.fmtNb(t.heures)} h effectuées sont notées. ` : ""}Les montants à recopier s'afficheront à partir du ${D(C.addDays(b.ech.fin, 1))}, quand tout sera complet.${n ? ` Déjà ${nPoints(n)} à corriger :` : ""}</p>${liste}`);
    if (b.etat === "incomplet") return boite("non", `Pas encore prêt : ${nPoints(n)} à corriger`, `<p>Aucun total n'est affiché, car il serait faux ou incomplet.${b.phase === "ouverte" && !b.decl ? ` Échéance : ${D(b.ech.cloture)}.` : ""}</p>${liste}`);
    if (b.etat === "vide") return b.decl && !b.decl.lignes.length
      ? boite("ok", "Aucun travail déclaré", `<p>Vous avez noté une déclaration sans activité le ${D(b.decl.date)}.</p>`)
      : boite("attente", `Aucun travail noté en ${M}`, `<p>Si vous avez travaillé, ajoutez vos interventions ou vos bulletins.${b.decl ? " Votre déclaration indique du travail qui n'est pas dans l'appli." : b.phase === "ouverte" ? " Sinon, actualisez-vous quand même sur France Travail." : ""}</p>`);
    if (b.decl) return b.ecarts.length
      ? boite("non", "Déclaration à vérifier", `<p>Vos données ont changé depuis votre déclaration du ${D(b.decl.date)}. L'étape 3 indique ce qui a changé.</p>${chiffres("Heures selon l'appli", "Brut selon l'appli")}`)
      : boite("ok", `Déjà déclaré le ${D(b.decl.date)}`, `<p>Ne recopiez pas ces chiffres une deuxième fois.</p>${chiffres("Heures déclarées", "Brut déclaré")}`);
    if (b.phase === "close") return boite("attente", "Calcul complet, mais actualisation fermée", `<p>Si vous avez déjà déclaré ce mois, notez-le à l'étape 3 pour comparer. Sinon, contactez France Travail (3949).${verif}</p>${chiffres("Heures calculées", "Brut calculé")}`);
    return boite("ok", "Prêt à recopier", `<p>Si tous vos remplacements ${Paie.deMois(b.mk)} sont notés, recopiez chaque ligne de l'étape 2 sur France Travail.${verif}</p>${chiffres("Heures à recopier", "Brut à recopier")}`);
  }
  function vuePaie() {
    const mk = ui.paie, b = Paie.bilan(state, mk), p = state.paie, t = b.total, euro = C.fmtEur, D = C.dateCourte, M = nomMois(mk);
    const net = (v, partiel) => (partiel ? (v ? `${euro(v)} +` : "–") : euro(v));
    const close = b.phase === "close", prov = b.etat === "incomplet" || b.etat === "encours", pv = prov ? " (provisoire)" : "";
    const k = (x) => `${x}|${mk}|${b.etat}|${b.decl ? 1 : 0}`; // quand l'état change, l'étape utile s'ouvre
    let html = `<div class="mois-nav"><button type="button" class="rond" data-act="paieMois" data-val="-1" aria-label="Mois précédent">${ico("gauche")}</button>
      <strong>${M}</strong><button type="button" class="rond" data-act="paieMois" data-val="1" aria-label="Mois suivant">${ico("droite")}</button></div>${noteMois()}`;
    html += carteEtat(b);
    if (!p.profil.actif) html += `<div class="bandeau">Pour estimer vos prochaines paies, recopiez un bulletin. <button class="lien" data-act="assistant">Créer mon profil</button></div>`;

    // étape 1
    const manque = b.points.length, vide = !b.unites.length && !b.vides.length;
    html += pli(k("p1"), "1. Vérifier mon travail", `
      <p class="aide">Vérifiez que tout le travail fait en ${M} est noté, même s'il sera payé plus tard.</p>
      ${listeAlertes(b.alertes)}
      ${b.unites.length ? b.unites.map(carteUnite).join("") : `<p>Aucun travail effectué n'est noté pour ce mois.</p>`}
      ${b.vides.map((u) => `<div class="unite a"><b>${esc(u.nom)}</b> <small>${esc(u.titre)}, ${dates(u)}</small>${u.prevues ? `<p class="aide">${C.fmtH(u.prevues)} prévues, non comptées.</p>` : ""}${listeAlertes(u.alertes)}
        <div class="u-act">${u.contrat ? `<button type="button" class="chip" data-act="bulletin" data-val="${esc(u.key)}">Saisir le bulletin</button><button type="button" class="chip" data-act="contrat" data-val="${esc(u.contrat.id)}">Contrat</button>` : ""}</div></div>`).join("")}
      <div class="u-act"><button type="button" class="chip" data-act="aller" data-val="saisir">Ajouter un remplacement</button><button type="button" class="chip" data-act="contrat" data-val="">Ajouter un contrat</button></div>`,
      { cls: "etape", ouvert: !b.pret || b.aVerifier > 0, info: manque ? `${nPoints(manque)} à corriger` : b.etat === "encours" ? "Mois en cours" : vide ? "Aucun travail noté" : b.aVerifier ? `${b.aVerifier} à vérifier` : "Complet" });

    // étape 2
    const arrondi = Math.abs(t.heures - t.hSaisies) > 0.005 || Math.abs(t.declarer - t.saisi) > 0.005;
    html += pli(k("p2"), "2. Recopier sur France Travail", `
      <p><strong>${b.phase === "avant" ? `Actualisation ouverte à partir du ${D(b.ech.ouverture)}.` : close ? `Actualisation fermée depuis le ${D(b.ech.cloture)}.` : `Actualisation ouverte jusqu'au ${D(b.ech.cloture)}.`}</strong></p>
      ${b.decl ? "<p>Vous avez déjà validé ce mois. Ne recopiez rien une deuxième fois.</p>" : b.pret ? `
        ${close ? "<p>Vous ne pouvez plus vous actualiser pour ce mois. Utilisez ces chiffres pour vérifier votre déclaration.</p>" : "<p>Recopiez chaque ligne séparément :</p>"}
        ${b.lignes.map((l) => `<div class="unite"><b>${esc(l.nom)}</b> <small>${esc(l.titre)}</small><div class="u-val"><span><small>Période</small><b>${dates(l)}</b></span><span><small>Heures</small><b>${l.h}</b></span><span><small>Brut</small><b>${C.fmtNb(l.brut)} €</b></span></div></div>`).join("")}
        <div class="avec-mot"><p>Total pour vérifier : <strong>${t.hSaisies} h et ${C.fmtNb(t.saisi)} €</strong>.</p>${motBtn("declarer")}</div>
        ${arrondi ? `<p class="aide">Avant de retirer les minutes et les centimes, le total est de ${C.fmtNb(t.heures)} h et ${euro(t.declarer)}. L'appli les retire sur chaque ligne. Le total à recopier peut donc être un peu plus bas.</p>` : ""}
        <button type="button" class="btn sec plein" data-act="copierDecl">Copier ces informations</button>`
        : b.etat === "vide" ? `<p>Aucun travail n'est noté. Vérifiez que vous n'avez rien oublié.${b.phase === "ouverte" ? " Si vous n'avez vraiment pas travaillé, vous devez quand même vous actualiser." : ""}</p>`
        : `<p>${b.etat === "encours" ? `Les chiffres à recopier s'afficheront à partir du ${D(C.addDays(b.ech.fin, 1))}.` : "Corrigez d'abord les points de l'étape 1. Aucun chiffre n'est affiché, car le total serait faux ou incomplet."}</p>`}
      ${b.phase === "ouverte" && !b.decl ? lienExterne("espace", "Ouvrir mon espace France Travail", "btn sec plein") : ""}
      <p class="aide">Déclarez aussi vos autres revenus ou changements de situation : arrêt maladie, formation, pension… L'appli n'envoie rien.</p>`,
      { cls: "etape", ouvert: !b.decl && b.pret, info: b.decl ? "Déjà fait" : b.pret ? (close ? "Actualisation fermée" : "Prêt") : b.etat === "vide" ? "Rien à recopier" : "Pas encore prêt" });

    // étape 3
    let suivi = "";
    if (b.decl) {
      suivi += `<div class="boite ${b.ecarts.length ? "rouge" : "vert"}"><strong>Déclaré le ${D(b.decl.date)}</strong>${b.ecarts.length
        ? `<ul>${b.ecarts.map((e) => `<li>${esc(texteEcart(e))}</li>`).join("")}</ul>${b.ecarts.some((e) => e.type === "en trop") ? "<p>Pour un travail absent, vérifiez d'abord qu'il n'a pas été oublié dans l'appli.</p>" : ""}<p>${prov ? `Ces écarts sont provisoires : corrigez d'abord les points de l'étape 1. ${close ? "Si un travail a été oublié, contactez France Travail sans attendre." : `Si l'échéance du ${D(b.ech.cloture)} approche, prévenez France Travail sans attendre.`}` : close ? "La période est fermée : écrivez à votre conseiller ou appelez le 3949." : `Écrivez à France Travail avant le ${D(b.ech.cloture)} : une actualisation validée ne se corrige pas en ligne.`} N'ajoutez pas cet écart à un autre mois sans consigne écrite.</p>`
        : "<p>Aucun écart avec les données actuelles.</p>"}</div>`;
      if (b.aJustifier.length) suivi += `<div class="boite orange"><strong>${C.todayIso() >= b.ech.justificatif ? `Justificatifs à envoyer sans attendre (échéance : avant le ${D(b.ech.justificatif)})` : `Justificatifs à envoyer avant le ${D(b.ech.justificatif)}`}</strong><ul>${b.aJustifier.map((u) => `<li>${esc(u.titre)}, ${dates(u)}${u.estime ? " : bulletin attendu" : ""}</li>`).join("")}</ul><p>Sans justificatif, une avance peut être récupérée. Si le bulletin tarde, demandez une attestation à la paie et une réponse écrite à France Travail.</p><p>Après l'envoi, ouvrez le bulletin à l'étape 1 et cochez « Bulletin transmis à France Travail ».</p></div>`;
      suivi += `<div class="actions-sec dessus"><button type="button" class="btn sec" data-act="declarer">Modifier</button><button type="button" class="btn danger" data-act="annulerDecl">Effacer ce suivi</button></div>`;
    } else if (b.phase === "avant") suivi = `<p>Cette étape commencera après votre actualisation, à partir du ${D(b.ech.ouverture)}.</p>`;
    else suivi = `<p>Après avoir validé sur France Travail, notez ici les chiffres envoyés. L'appli pourra alors vous signaler les écarts et les justificatifs manquants.</p>
      <button type="button" class="btn ${b.pret && !close ? "prim" : "sec"} plein" data-act="declarer">J'ai déjà validé sur France Travail</button>`;
    html += pli(k("p3"), "3. Suivre ma déclaration", suivi, { cls: "etape", ouvert: !!b.decl || (b.phase !== "avant" && (b.pret || b.etat === "vide" || close)),
      info: b.decl ? (b.ecarts.length ? "À vérifier" : b.aJustifier.length ? "Justificatif à envoyer" : "À jour") : b.phase === "avant" ? "Plus tard" : "Déclaration non notée" });

    // argent attendu
    const attendu = b.paye.provisoire || b.paye.aConfirmer;
    const prv = Paie.prevision(state).filter((u) => u.paiement === mk && !u.reel), pvNet = prv.reduce((t, u) => t + (u.netPaye || 0), 0);
    const lignePrevue = (u) => `<tr class="prevue"><td>${esc(u.titre)}<br><small>${dates(u)} · <b>prévu${u.incertaines ? ", en partie à confirmer" : ""}</b>${u.paieAConfirmer ? " · date de paie à confirmer" : ""}</small></td><td>${euro(u.brut)}</td><td>${u.netPaye == null ? "–" : euro(u.netPaye)}<br><small>estimé</small></td></tr>`;
    const tablePrevue = prv.length ? `<h3>Si le travail prévu a lieu</h3><div class="defile" tabindex="0" role="region" aria-label="Tableau"><table class="tab paie"><thead><tr><th>Travail prévu</th><th>Brut</th><th>Net</th></tr></thead><tbody>${prv.map(lignePrevue).join("")}</tbody></table></div><p class="aide">Ces montants comprennent tout le travail du mois, déjà fait ou encore prévu. Ils ne sont pas ajoutés au total ci-dessus. Ils ne servent jamais pour la déclaration à France Travail.</p>` : "";
    html += `<h2 class="sous-titre">Pour aller plus loin</h2>` + pli("argent", `Argent attendu en ${M}`, `${b.payees.length ? `<div class="defile" tabindex="0" role="region" aria-label="Tableau"><table class="tab paie"><thead><tr><th>Travail</th><th>Brut</th><th>Net</th></tr></thead><tbody>
      ${b.payees.map((u) => `<tr><td>${esc(u.titre)}<br><small>${dates(u)}${u.mois !== mk ? ` · <b>à déclarer en ${C.MOIS[+u.mois.slice(5) - 1]}</b>` : ""}${u.paieAConfirmer ? " · <b>date de paie à confirmer</b>" : ""}</small></td><td>${euro(u.brut)}</td><td>${u.netPaye == null ? "–" : euro(u.netPaye)}${u.netReel ? "" : "<br><small>estimé</small>"}</td></tr>`).join("")}
      <tr class="tot"><td>Total</td><td>${euro(b.paye.brut)}</td><td>${net(b.paye.netPaye, b.paye.partiel)}</td></tr></tbody></table></div>
      ${b.paye.aConfirmer ? `<div class="boite orange">Au moins une date de paie est à confirmer. Ce total peut changer.</div>` : ""}
      ${b.paye.netAvant ? `<p class="aide">Net avant impôt : ${net(b.paye.netAvant, b.paye.partiel)}. Comparez le total avec vos virements.</p>` : ""}` : `<p>Aucune paie attendue ce mois-ci.</p>`}
      ${b.paye.partiel ? `<p class="aide">« + » : le net d'un autre employeur n'est pas compris.</p>` : ""}
      ${tablePrevue}
      <p class="aide">${p.profil.actif && p.profil.cloture ? `Dans votre profil, un contrat terminé après le ${p.profil.cloture} est prévu sur la paie suivante. Faites confirmer cette règle par la paie ou changez le mois dans le contrat.` : "Vous pouvez changer le mois de paie dans chaque contrat."}</p>`,
      { info: b.payees.length ? `${net(b.paye.netPaye, b.paye.partiel)}${attendu ? " (provisoire)" : ""}${prv.length ? ` + ${euro(pvNet)} prévus` : ""}` : prv.length ? `${euro(pvNet)} si le prévu a lieu` : "Rien de prévu" });

    // ARE
    const ouvrir = `<button type="button" class="btn sec plein" data-act="aller" data-val="reglages">Ouvrir les réglages</button>`, ctl = b.areControle;
    const pasAre = { absente: `<p>Ajoutez votre allocation pour <strong>un jour</strong> et votre salaire journalier de référence (SJR) dans Réglages. Ces montants sont sur votre notification de droits.</p>${ouvrir}`,
      invalide: `<div class="boite rouge">${esc(ctl.erreur || "")}</div>${ouvrir}`,
      encours: `<p>L'estimation s'affichera quand le mois sera terminé et complet.</p>`,
      incomplet: `<p>Pas d'estimation pour le moment : corrigez d'abord ${b.points.length > 1 ? `les ${b.points.length} points` : "le point"} de l'étape 1.</p>`,
      vide: b.decl ? `<p>Pas d'estimation : votre déclaration indique du travail qui n'est pas dans l'appli.</p>` : `<p>Pas d'estimation, car aucun travail n'est noté. Si vous n'avez vraiment pas travaillé, validez votre actualisation sur France Travail, puis touchez « J'ai déjà validé sur France Travail ».</p>` }[b.areEtat];
    const detailAre = (a, brut) => `<dl class="det"><dt>Brut utilisé</dt><dd>${euro(brut)}</dd><dt>Déduction de 70 %</dt><dd>${euro(a.deduction)}</dd><dt>Jours payés</dt><dd>${a.jours}</dd><dt><b>ARE brute estimée</b></dt><dd><b>${euro(a.montant)}</b></dd><dt>Si avance de 80 %</dt><dd>${euro(a.avance)}</dd></dl>`;
    html += pli("are", `Allocation chômage (ARE) pour ${M}`, `<div class="avec-mot"><p>Estimation de l'allocation brute :</p>${motBtn("are")}</div>${pasAre || `
      ${b.areDeclaree ? `<h3>Selon ma déclaration</h3>${detailAre(b.areDeclaree, b.areDeclaree.brut)}<h3>Après correction</h3>${detailAre(b.are, t.saisi)}<p class="aide">France Travail utilisera d'abord votre déclaration. Le montant peut changer après correction et examen des justificatifs.</p>` : detailAre(b.are, t.saisi)}
      ${ctl.alerte ? `<div class="boite orange">${esc(ctl.alerte)}</div>` : ""}
      ${b.are.plafonne || (b.areDeclaree && b.areDeclaree.plafonne) ? `<p class="aide">L'ARE et le salaire brut sont limités ensemble à ${euro(b.are.plafond)}.</p>` : b.are.plafond == null ? `<p class="aide">Plafond non vérifié : ajoutez votre SJR dans Réglages.</p>` : ""}
      <p class="aide">Ne tient pas compte de l'impôt, des autres retenues, d'un trop-perçu ou de la fin de vos droits. Les jours non payés restent en général utilisables plus tard. France Travail fixe le montant définitif.</p>`}
      ${p.are.aj ? avecMot(`<label class="champ"><span>Jours indemnisables en ${M}</span><span class="avec-unite"><input type="text" inputmode="numeric" data-j="${mk}" value="${b.areJours}"><i>jours</i></span></label>`, "jours") + `<p class="aide">Ce nombre ne change que ce mois.</p>` : ""}`,
      { info: b.areEtat === "ok" ? (b.areDeclaree && b.areDeclaree.montant !== b.are.montant ? "2 résultats possibles" : `${euro(b.are.montant)} brut`) : b.areEtat === "absente" || b.areEtat === "invalide" ? "À compléter" : "Pas encore prête" });

    // calcul
    const d = [["Salaire, primes et majorations", euro(t.salaire)], ["Congés payés", euro(t.cp)], ["<b>Brut à déclarer, avec les centimes</b>", `<b>${prov ? "pas encore prêt" : euro(t.declarer)}</b>`],
      ["Prime de fin de contrat : à ne pas déclarer", euro(t.ifc)], ["<b>Total brut</b>", `<b>${euro(t.brut)}</b>`], ["Net avant impôt", net(t.netAvant, t.netPartiel)], ["Net après impôt", net(t.netPaye, t.netPartiel)]];
    const est = b.unites.filter((u) => u.estime && u.emp.profil), se = (x) => Paie.r2(est.reduce((y, u) => y + (u.est[x] || 0), 0));
    html += pli("calcul", `Détail du calcul pour ${M}`, `<dl class="det">${d.map(([x, y]) => `<dt>${x}</dt><dd>${y}</dd>`).join("")}</dl>
      ${est.length ? pli("calculEst", "Détail de la partie estimée", `<dl class="det">${[["Salaire de base", "base"], ["Indemnité de sujétion", "sujetion"], ["Complément SMIC", "smic"], ["Dimanches et jours fériés", "dimanche"], ["Nuit", "nuit"], ["Revalorisation", "revalo"], ["Prime de fin de contrat", "ifc"], ["Congés payés", "cp"], ["Total brut", "brut"]].filter(([, x]) => se(x)).map(([l, x]) => `<dt>${l}</dt><dd>${euro(se(x))}</dd>`).join("")}</dl>`) : ""}
      ${t.netPartiel ? `<p class="aide">« + » : le net d'un autre employeur n'est pas compris.</p>` : ""}
      <p class="aide">Le net réel peut varier selon le plafond de la Sécurité sociale, la mutuelle et le taux d'impôt.</p>`, { info: t.brut ? `${euro(t.brut)} brut${pv}` : "" });

    const cs = p.contrats.slice().sort((x, y) => y.du.localeCompare(x.du));
    const totC = (c) => { const x = Paie.totalContrat(state, c.id); return x.mois.length ? `<small>${x.reel ? "Bulletin" : "≈"} ${euro(x.brut)} brut${x.netPaye != null ? ` · ${x.reel ? "" : "≈ "}${euro(x.netPaye)} net` : ""}${x.prevu ? (x.incertain ? " · prévu, en partie à confirmer" : " · avec le prévu") : ""}</small>` : ""; };
    html += pli("contrats", "Mes contrats", `${cs.map((c) => `<button type="button" class="contrat" data-act="contrat" data-val="${esc(c.id)}"><span><b>${esc(Paie.libelle(c))}</b><small>${esc(c.lieu)}</small>${totC(c)}</span><span>${D(c.du)}${c.au ? (c.au !== c.du ? ` → ${D(c.au)}` : "") : " → en cours"}</span></button>`).join("") || `<p>Aucun contrat enregistré.</p>`}
      <div class="avec-mot"><button type="button" class="btn sec plein" data-act="contrat" data-val="">Ajouter un contrat</button>${motBtn("contrat")}</div>`, { info: cs.length ? String(cs.length) : "Aucun" });
    return html;
  }
  async function confirmerMoisPaie(key) {
    const u = Paie.unites(state).find((x) => x.key === key); if (!u || !u.contrat) return;
    const choisi = (u.contrat.paiements || {})[u.mois] || "", l = [0, 1, 2, 3].map((n) => Paie.decaler(u.mois, n));
    if (choisi && !l.includes(choisi)) l.push(choisi);
    const r = await modal({ titre: `Paie du travail ${Paie.deMois(u.mois)}`, html: `<p>Ce contrat dure plusieurs mois. Demandez au service paie dans quel mois ce travail sera payé.</p>
      <label class="champ"><span>Mois de paie</span><select id="mp-mois"><option value="">Je ne sais pas encore (l'appli prévoit la date)</option>${l.map((x) => `<option value="${x}" ${x === choisi ? "selected" : ""}>${nomMois(x)}</option>`).join("")}</select></label>
      <p class="aide">Cela ne change pas votre déclaration : ce travail reste à déclarer en ${nomMois(u.mois)}.</p>`,
      boutons: [["ok", "Enregistrer", "prim"], ["non", "Annuler", "sec"]], lire: () => ({ m: val("mp-mois") }) });
    if (!r || r.action !== "ok") return;
    const c = state.paie.contrats.find((x) => x.id === u.contrat.id); if (!c) return;
    snapshot("mois de paie");
    const pm = { ...(c.paiements || {}) }; if (r.valeurs.m) pm[u.mois] = r.valeurs.m; else delete pm[u.mois];
    c.paiements = pm; c.updatedAt = Date.now(); save(); render(); toast("Mois de paie enregistré.", true);
  }

  function champM(id, lab, v, type, plus, mot) {
    return avecMot(`<label class="champ"><span>${lab}</span><input id="${id}" type="${type || "text"}" ${type ? "" : 'inputmode="decimal"'} value="${esc(v == null ? "" : type ? v : numTxt(v))}" ${plus || ""}></label>`, mot);
  }
  const val = (id) => { const e = $("#" + id); return e ? (e.type === "checkbox" || e.type === "radio" ? e.checked : e.value.trim()) : ""; };

  async function editerContrat(id, defaut) {
    const ex = state.paie.contrats.find((c) => c.id === id);
    const c = ex || { id: uid(), lieu: (state.paie.profil.actif && state.paie.profil.nom) || state.prefs.lieu || "", numero: "", du: "", au: "", ifc: true, paiement: "", reels: {}, ...(defaut || {}) };
    const actuel = () => state.paie.contrats.find((x) => x.id === c.id) || c; // version à jour, bulletins compris
    const ch = { lieu: "k-lieu", numero: "k-num", du: "k-du", au: "k-au", paiement: "k-paie" };
    const r = await modal({ cle: `contrat|${ex ? id : ""}`, titre: ex ? "Modifier le contrat" : "Ajouter un contrat", html: `
      ${champM("k-lieu", "Employeur", c.lieu, "text", 'list="k-emps" autocomplete="off"')}<datalist id="k-emps">${[...new Set([state.paie.profil.nom, ...state.lieux.map((l) => l.nom)].filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
      ${champM("k-num", "Numéro du contrat (facultatif)", c.numero, "text", 'autocomplete="off"')}
      <div class="ligne2">${champM("k-du", "Du", c.du, "date")}${champM("k-au", "Au (vide si en cours)", c.au, "date")}</div>
      ${champM("k-paie", "Mois de paie (vide = automatique)", c.paiement, "month", 'placeholder="2026-12"')}
      <p class="aide">Pour un contrat sur plusieurs mois, ce choix concerne le dernier mois. Vous pourrez confirmer les autres à l'étape 1 de l'onglet Paie.</p>
      <label class="bascule"><input id="k-ifc" type="checkbox" ${c.ifc !== false ? "checked" : ""}><span>Prime de fin de contrat prévue</span></label>
      <p class="aide">Décochez cette case si la prime n'est pas due, par exemple pour un contrat saisonnier ou si vous êtes embauché en CDI.</p>`,
      boutons: [["ok", "Enregistrer", "prim"], ...(ex ? [["sup", "Supprimer", "danger"]] : []), ["non", "Annuler", "sec"]],
      lire: () => ({ lieu: val("k-lieu"), numero: val("k-num"), du: val("k-du"), au: val("k-au"), paiement: val("k-paie"), ifc: val("k-ifc") }),
      valider: (v) => {
        const x = { ...actuel(), ...v }, l = Paie.erreursContrat(x, state.paie.contrats).map((e) => ({ id: ch[e.k], t: e.t }));
        const fin = x.au && x.au.slice(0, 7);
        const hors = Object.keys(x.reels || {}).filter((m) => x.du && (m < x.du.slice(0, 7) || (fin && m > fin && !(m === Paie.decaler(fin, 1) && x.au === Paie.echeances(fin).fin))));
        if (!l.length && hors.length) l.push({ id: hors[0] < x.du.slice(0, 7) ? "k-du" : "k-au", t: `Un bulletin est enregistré pour ${hors.map(nomMois).join(", ")}, en dehors de ces dates.` });
        return l;
      } });
    if (!r || r.action === "non") return;
    if (r.action === "sup") {
      const n = state.entries.filter((e) => e.contratId === id).length, nb = Object.keys(actuel().reels || {}).length;
      const o = await modal({ titre: "Supprimer ce contrat ?", html: `<p>${esc(Paie.libelle(ex))}${nb ? ` et ${nb} bulletin(s) saisi(s)` : ""}. ${n ? `${n} intervention(s) resteront dans le journal, sans ce contrat.` : "Le journal ne change pas."}</p>`, boutons: [["ok", "Supprimer", "danger"], ["non", "Annuler", "sec"]] });
      if (o !== "ok") return;
      snapshot("suppression du contrat");
      jeter("contrat", id, `${Paie.libelle(ex)}, ${ex.lieu}`, actuel(), { liens: state.entries.filter((e) => e.contratId === id).map((e) => e.id) });
      state.paie.contrats = state.paie.contrats.filter((x) => x.id !== id);
      for (const e of state.entries) if (e.contratId === id) { e.contratId = ""; e.updatedAt = Date.now(); }
      if (draft.contratId === id) draft.contratId = "";
      save(); render(); toast("Contrat supprimé.", true); return;
    }
    const neuf = { ...actuel(), ...r.valeurs, updatedAt: Date.now() };
    snapshot(ex ? "modification du contrat" : "ajout du contrat");
    const i = state.paie.contrats.findIndex((x) => x.id === c.id);
    if (i >= 0) state.paie.contrats[i] = neuf; else state.paie.contrats.push(neuf);
    save(); render(); toast("Contrat enregistré.", true);
  }

  async function saisirBulletin(key) {
    const u = Paie.unites(state).find((x) => x.key === key); if (!u || !u.contrat) return;
    const R = u.reel, x = R || { heures: "", brut: "", ifc: "", cp: "", netAvant: "", netPaye: "", transmis: false };
    const ch = { heures: "b-h", brut: "b-brut", ifc: "b-ifc", cp: "b-cp", netAvant: "b-av", netPaye: "b-net" };
    const lu = (v) => ({ ...v, heures: C.parseDuree(v.heures), brut: parseNum(v.brut), ifc: parseNum(v.ifc), cp: parseNum(v.cp), netAvant: parseNum(v.netAvant), netPaye: parseNum(v.netPaye) });
    const r = await modal({ cle: `bulletin|${key}`, titre: `Bulletin : ${u.titre}, travail ${Paie.deMois(u.mois)}`, html: `
      <p class="aide">Recopiez seulement ce qui concerne le travail de <strong>${nomMois(u.mois)}</strong>, même si le bulletin porte un autre mois. S'il regroupe plusieurs mois ou contrats, demandez le détail à la paie.</p>
      ${champM("b-h", "Heures payées", x.heures, "", `placeholder="Saisies : ${C.fmtNb(u.h)}"`)}
      ${champM("b-brut", "Total brut (€)", x.brut, "", "", "brut")}
      ${champM("b-ifc", "Prime de fin de contrat (€)", x.ifc, "", "", "ifc")}
      ${champM("b-cp", "Congés payés (€)", x.cp, "", "", "cp")}
      ${champM("b-av", "Net avant impôt (€)", x.netAvant, "", "", "net")}
      ${champM("b-net", "Net payé (€)", x.netPaye)}
      <label class="bascule"><input id="b-tr" type="checkbox" ${x.transmis ? "checked" : ""}><span>Bulletin transmis à France Travail</span></label>`,
      boutons: [["ok", "Enregistrer", "prim"], ...(R ? [["sup", "Revenir à l'estimation", "danger"]] : []), ["non", "Annuler", "sec"]],
      lire: () => ({ heures: val("b-h"), brut: val("b-brut"), ifc: val("b-ifc"), cp: val("b-cp"), netAvant: val("b-av"), netPaye: val("b-net"), transmis: val("b-tr") }),
      valider: (v) => Paie.erreursReel(lu(v)).map((e) => ({ id: ch[e.k], t: e.t })) });
    if (!r || r.action === "non") return;
    const c = state.paie.contrats.find((k) => k.id === u.contrat.id);
    if (!c) { await modal({ titre: "Contrat supprimé", html: "<p>Ce contrat a été supprimé dans une autre fenêtre. Le bulletin n'a pas été enregistré.</p>", boutons: [["ok", "Compris", "prim"]] }); return; }
    snapshot(r.action === "sup" ? "retrait du bulletin" : "bulletin"); c.updatedAt = Date.now();
    if (r.action === "sup") { const reels = { ...c.reels }; if (reels[u.mois]) jeter("bulletin", `${c.id}/${u.mois}`, `${Paie.libelle(c)}, travail ${Paie.deMois(u.mois)}`, reels[u.mois], { contrat: c.id, mois: u.mois }); delete reels[u.mois]; c.reels = reels; save(); render(); toast("Bulletin retiré. L'estimation est de nouveau utilisée.", true); return; }
    const N = { ...lu(r.valeurs), updatedAt: Date.now() };
    c.reels = { ...(c.reels || {}), [u.mois]: N };
    save(); render(); toast(`Bulletin enregistré : ${C.fmtEur(N.brut - N.ifc)} à déclarer.`, true);
  }

  async function noterDeclaration() {
    const mk = ui.paie, b = Paie.bilan(state, mk), t = C.todayIso();
    if (b.phase === "avant") return;
    const bloq = [...b.alertes.filter((a) => a.code === "mois"), ...b.points];
    // une activité à corriger n'est jamais préremplie : il faut recopier le récapitulatif de France Travail
    const douteux = new Set(b.unites.filter((u) => u.alertes.some((a) => a.bloquant)).map((u) => u.key));
    const vider = (l) => (douteux.has(l.key) ? { ...l, h: "", brut: "" } : l);
    const L = [...(b.decl ? b.decl.lignes : b.lignes.map(vider)).map((l) => ({ ...l, ok: true })), ...(b.decl ? b.ecarts.filter((e) => e.type === "manquant").map((e) => ({ ...vider(e.apres), ok: false })) : [])];
    const date = b.decl ? b.decl.date : b.phase === "ouverte" ? t : "";
    const lu = (v) => L.map((l, i) => ({ ...l, ...v.l[i], h: parseNum(v.l[i].h), brut: parseNum(v.l[i].brut) }));
    const entier = (n) => n !== "" && Number.isInteger(n) && n >= 0;
    const r = await modal({ cle: `declaration|${mk}`, sig: L.map((l) => l.key).join(), titre: `Ce que j'ai déclaré pour ${nomMois(mk)}`, html: `
      ${!b.decl && bloq.length ? `<div class="boite orange"><strong>Les calculs de l'appli ne sont pas prêts</strong>${listeAlertes(bloq)}</div>` : ""}
      <p>Reprenez <strong>exactement</strong> le récapitulatif de France Travail. Décochez ce que vous n'avez pas déclaré.</p>
      ${champM("d-date", "Date de validation", date, "date", `min="${b.ech.ouverture}" max="${t < b.ech.cloture ? t : b.ech.cloture}"`)}
      ${L.map((l, i) => `<fieldset class="decl"><label class="bascule"><input type="checkbox" id="d-ok${i}" ${l.ok ? "checked" : ""}><span>${esc(l.nom)}, ${dates(l)}</span></label>
        <div class="ligne2">${champM("d-h" + i, "Heures", l.h)}${champM("d-b" + i, "Brut (€)", l.brut)}</div></fieldset>`).join("") || "<p>Aucune activité déclarée.</p>"}
      <p class="aide">L'appli comparera ensuite ces chiffres avec vos nouvelles saisies et vos bulletins.</p>`,
      boutons: [["ok", "Enregistrer", "prim"], ["non", "Annuler", "sec"]],
      lire: () => ({ date: val("d-date"), l: L.map((l, i) => ({ ok: val("d-ok" + i), h: val("d-h" + i), brut: val("d-b" + i) })) }),
      valider: (v) => {
        const e = [], d = v.date;
        if (!C.isIso(d) || d < b.ech.ouverture || d > b.ech.cloture || d > t) e.push({ id: "d-date", t: `La date doit être comprise entre le ${C.dateCourte(b.ech.ouverture)} et le ${C.dateCourte(b.ech.cloture)}, sans être dans le futur.` });
        lu(v).forEach((l, i) => { if (!l.ok) return;
          if (!entier(l.h)) e.push({ id: "d-h" + i, t: "Recopiez le nombre entier déclaré." });
          if (!entier(l.brut)) e.push({ id: "d-b" + i, t: "Recopiez le nombre entier déclaré." }); });
        return e;
      } });
    if (!r || r.action !== "ok") return;
    const lignes = lu(r.valeurs).filter((l) => l.ok).map(({ ok, ...l }) => l);
    snapshot("déclaration"); state.paie.declarations[mk] = { date: r.valeurs.date, lignes, maj: Date.now() };
    save(); render(); toast("Déclaration notée. Rien n'a été envoyé à France Travail.", true);
  }
  async function copierDeclaration() {
    recevoir();
    const b = Paie.bilan(state, ui.paie), txt = Paie.texte(b);
    if (!b.pret) { render(); toast("Copie impossible : corrigez d'abord les points en rouge."); return; }
    try { await navigator.clipboard.writeText(txt); toast("Déclaration copiée."); }
    catch (e) { await modal({ titre: "À copier", html: `<textarea rows="9" readonly>${esc(txt)}</textarea>`, boutons: [["ok", "Fermer", "prim"]] }); }
  }
  async function lireProfil(file) {
    let o; try { o = JSON.parse(await file.text()); } catch (e) { o = null; }
    if (o && (o.app === "suivi-remplacements" || Coffre.estChiffre(o))) { await restaurer(file); return; }
    await appliquerProfil(o);
  }
  async function appliquerProfil(o) {
    const err = Paie.validerProfil(o);
    if (err) { await modal({ titre: "Import impossible", html: `<p>${esc(err)}</p>`, boutons: [["ok", "Compris", "prim"]] }); return; }
    const f = Paie.importerProfil(state, o), i = f.info;
    const r = await modal({ titre: `Importer « ${o.profil.nom || "profil de paie"} » ?`, html: `<ul><li>${state.paie.profil.actif ? "Le profil et les barèmes actuels seront <strong>remplacés</strong>. Votre taux d'impôt sera gardé." : "Le profil de paie sera activé."}</li>
      <li>${i.contrats} contrat(s) ajouté(s)${i.contratsGardes ? `, ${i.contratsGardes} déjà présent(s) et non modifié(s)` : ""}.</li><li>${i.entries} intervention(s) ajoutée(s).</li>
      ${i.ignorees.length ? `<li><strong>Déjà saisi le ${i.ignorees.map(C.dateCourte).join(", ")}</strong> : l'intervention du fichier n'est pas ajoutée. Vérifiez la vôtre.</li>` : ""}</ul><p>Tout reste sur cet appareil.</p>`,
      boutons: [["ok", "Importer", "prim"], ["non", "Annuler", "sec"]] });
    if (r !== "ok") return;
    snapshot("import du profil"); state = preparer(Paie.importerProfil(state, o).state); state.prefs = { ...state.prefs, accueilVu: true }; save(); if (ui.vue === "paie") render(); else aller("paie");
    toast("Profil de paie importé.", true);
  }

  // Assistant : recopier un bulletin suffit pour créer le profil
  async function assistantBulletin(nom) {
    let x = { nom: nom || state.paie.profil.nom || state.prefs.lieu || "", enr: true }, res = null;
    const K = ["nom", "du", "au", "heures", "brut", "ifc", "cp", "hDim", "eDim", "netAvant", "netPaye"];
    const lu = (v) => ({ ...v, heures: C.parseDuree(v.heures), hDim: v.hDim === "" ? "" : C.parseDuree(v.hDim), ...Object.fromEntries(["brut", "ifc", "cp", "eDim", "netAvant", "netPaye"].map((k) => [k, parseNum(v[k])])) });
    for (;;) {
      const r = await modal({ cle: "assistant", titre: "Recopier un bulletin", html: `
        <p class="aide">Choisissez un bulletin pour un seul contrat et sans absence. S'il couvre plusieurs mois ou plusieurs contrats, demandez le détail à la paie.</p>
        ${champM("w-nom", "Employeur", x.nom, "text", 'autocomplete="off"')}
        <div class="ligne2">${champM("w-du", "Contrat : du", x.du, "date")}${champM("w-au", "au", x.au, "date")}</div>
        ${champM("w-heures", "Heures payées", x.heures, "text", 'placeholder="Exemple : 36,50 ou 36h30" autocomplete="off"')}
        ${champM("w-brut", "Total brut (€)", x.brut, "text", 'inputmode="decimal"', "brut")}
        ${champM("w-ifc", "Prime de fin de contrat (€), 0 si absente", x.ifc, "text", 'inputmode="decimal"', "ifc")}
        ${champM("w-cp", "Congés payés versés (€), 0 si absents", x.cp, "text", 'inputmode="decimal"', "cp")}
        <h3>Dimanches et jours fériés (si vous en avez fait)</h3>
        ${champM("w-hDim", "Heures payées ces jours-là", x.hDim, "text", 'autocomplete="off"')}
        ${champM("w-eDim", "Supplément payé pour ces heures (€)", x.eDim, "text", 'inputmode="decimal"', "dimanche")}
        <h3>Pour estimer le net</h3>
        ${champM("w-netAvant", "Net avant impôt (€)", x.netAvant, "text", 'inputmode="decimal"', "net")}
        ${champM("w-netPaye", "Net payé (€)", x.netPaye, "text", 'inputmode="decimal"')}
        <label class="bascule"><input type="checkbox" id="w-enr" ${x.enr ? "checked" : ""}><span>Enregistrer aussi ce contrat et son bulletin</span></label>`,
        boutons: [["ok", "Voir le résultat", "prim"], ["non", "Annuler", "sec"]],
        lire: () => ({ ...Object.fromEntries(K.map((k) => [k, val("w-" + k)])), enr: val("w-enr") }),
        valider: (v) => { res = Paie.profilDepuisBulletin(lu(v)); return res.erreurs.map((e) => ({ id: "w-" + e.k, t: e.t })); } });
      if (!r || r.action !== "ok") return;
      x = r.valeurs; res = Paie.profilDepuisBulletin(lu(x));
      const f = res.profil, v = f.versions[0], pr = state.paie.profil, pct = (n) => `${C.fmtNb(n * 100, 2)} %`;
      const ex = Paie.exemple({ ...state, paie: { ...state.paie, profil: f } }, x.au);
      const q = await modal({ titre: "Vérifiez le résultat", html: `
        ${pr.actif ? `<div class="boite rouge sous"><strong>Le profil actuel (${esc(pr.nom || "sans nom")}) sera remplacé.</strong>${pr.versions.some((z) => !(z.horaire > 0)) ? " Il utilise des règles plus détaillées : le remplacer peut rendre les estimations moins précises." : ""} Vous pourrez annuler ce changement.</div>` : ""}
        <dl class="det"><dt>Employeur</dt><dd>${esc(f.nom)}</dd><dt>Salaire brut par heure</dt><dd>${C.fmtEur(v.horaire)}</dd>${v.dimEur ? `<dt>Supplément par heure, dimanche ou férié</dt><dd>${C.fmtEur(v.dimEur)}</dd>` : ""}
        <dt>Prime de fin de contrat</dt><dd>${pct(f.ifc)}</dd><dt>Congés payés</dt><dd>${pct(f.cp)}</dd><dt>Net avant impôt ÷ brut</dt><dd>${pct(f.tauxNet)}</dd>${res.impotConnu ? `<dt>Taux d'impôt</dt><dd>${pct(f.pas)}</dd>` : ""}</dl>
        <p><strong>Exemple pour 10 h ordinaires :</strong> ${C.fmtEur(ex.brut)} brut, dont ${C.fmtEur(ex.declarer)} à déclarer, soit environ ${C.fmtEur(ex.net)} net.</p>
        <p class="aide">${res.netConnu ? "" : "Sans le net du bulletin, le calcul utilise 77 % du brut. "}${res.impotConnu ? "" : `Pour l'impôt, le calcul utilise ${pct(pr.pas || 0)}. `}Une prime versée une seule fois peut fausser le salaire par heure. Les heures supplémentaires, les nuits et les absences ne sont pas calculées. Vérifiez le prochain bulletin.</p>`,
        boutons: [["ok", "Utiliser ce profil", "prim"], ["retour", "Corriger mes réponses", "sec"], ["non", "Annuler", "lien"]] });
      if (q === "retour") continue;
      if (q !== "ok") return;
      snapshot("profil créé depuis un bulletin");
      const memeEmp = Paie.norm(pr.nom) === Paie.norm(f.nom);
      state.paie.profil = { ...f, pas: res.impotConnu ? f.pas : pr.pas || 0, lieux: memeEmp ? pr.lieux : "", tous: memeEmp ? pr.tous : false, cloture: memeEmp ? pr.cloture : f.cloture };
      state.prefs = { ...state.prefs, accueilVu: true };
      let suite = "";
      if (x.enr) {
        const l = state.paie.contrats, t = Date.now(), reel = { ...res.reel, updatedAt: t }, mk = x.du.slice(0, 7);
        const c = l.find((k) => k.du === x.du && k.au === x.au && Paie.norm(k.lieu) === Paie.norm(x.nom));
        if (c && ((c.reels || {})[mk] || !res.unSeulMois)) suite = " Ce contrat existait déjà et n'a pas été modifié.";
        else if (c) { c.reels = { ...(c.reels || {}), [mk]: reel }; c.updatedAt = t; suite = " Le bulletin a été ajouté au contrat."; }
        else { l.push({ id: uid(), lieu: x.nom, numero: "", du: x.du, au: x.au, ifc: true, paiement: "", reels: res.unSeulMois ? { [mk]: reel } : {}, updatedAt: t });
          suite = res.unSeulMois ? " Le contrat et le bulletin ont été ajoutés." : " Le contrat a été ajouté. Comme il couvre plusieurs mois, saisissez chaque mois dans l'onglet Paie."; }
      }
      if (!saisieModifiee() && !draft.lieu) poser({ ...draft, lieu: f.nom });
      save(); render(); toast(`Profil de paie créé.${suite}`, true);
      return;
    }
  }

  // Avant un changement important, on montre son effet. « faire » applique le réglage à l'état reçu.
  async function changerReglage({ faire, alerte, toujours }) {
    const essai = { ...state, settings: { ...state.settings }, paie: cloner(state.paie), lieux: cloner(state.lieux) };
    faire(essai);
    const mesure = (st) => { const e = Paie.exemple(st); return [["10 h ordinaires, brut", e.brut], ["10 h ordinaires, net", e.net], [`Travail ${Paie.deMois(ui.paie)}, brut`, Paie.bilan(st, ui.paie).total.brut]]; };
    const ap = mesure(essai), l = mesure(state).map(([n, a], i) => [n, a, ap[i][1]]).filter(([, a, b]) => Math.abs((a || 0) - (b || 0)) > 0.004);
    const gros = l.some(([, a, b]) => toujours || (a && Math.abs((b || 0) - a) > Math.max(2, a * 0.05)));
    if (alerte || gros) {
      const E = (v) => (v == null ? "–" : C.fmtEur(v));
      const x = await modal({ titre: "Vérifiez ce changement", html: `${alerte ? `<div class="boite orange sous">${esc(alerte)}</div>` : ""}
        ${l.length ? `<p>Voici l'effet de ce réglage :</p><div class="defile" tabindex="0" role="region" aria-label="Tableau"><table class="tab paie"><thead><tr><th>Exemple</th><th>Avant</th><th>Après</th></tr></thead><tbody>${l.map(([n, a, b]) => `<tr><td>${n}</td><td>${E(a)}</td><td><b>${E(b)}</b></td></tr>`).join("")}</tbody></table></div>` : "<p>Vérifiez cette valeur avant de l'enregistrer.</p>"}`,
        boutons: [["ok", "Enregistrer ce changement", "prim"], ["non", "Annuler", "sec"]] });
      if (x !== "ok") { render(); return false; }
    }
    snapshot("réglage"); faire(state); save(); // état à jour, même si une autre fenêtre a enregistré entre-temps
    if (alerte || gros || toujours) render();
    { const z = $("#are-info"); if (z) z.innerHTML = infoAre(); } { const z = $("#ex-paie"); if (z) z.innerHTML = textePaie(); }
    toast("Réglage enregistré.", true);
    return true;
  }
  async function refuser(texte) {
    render(); // remet la valeur enregistrée
    await modal({ titre: "Valeur non enregistrée", html: `<p>${esc(texte)}</p>`, boutons: [["ok", "Corriger", "prim"]] });
  }

  // Réglages de paie : chemin « profil.pas », « are.aj », « v.2026-01-01.point »…
  function cheminPaie(ch, st) { const x = (st || state).paie, q = ch.split("."); return q[0] === "v" ? [x.profil.versions.find((v) => v.du === q[1]), q[2]] : [x[q[0]], q[1]]; }
  function champPaie(ch, lab, type, aide, mot) {
    const [o, k] = cheminPaie(ch), v = o[k];
    if (type === "oui") return `<label class="bascule"><input type="checkbox" data-p="${ch}" ${v ? "checked" : ""}><span>${lab}</span></label>${aide ? `<p class="aide">${aide}</p>` : ""}`;
    const t = type === "texte" ? v : numTxt(type === "pct" ? Math.round(v * 1e6) / 1e4 : v), unite = { pct: "%", eur: "€", j: "jours", jour: "du mois", pts: "points/h", h: "h" }[type] || "";
    return avecMot(`<label class="champ"><span>${lab}</span><span class="avec-unite"><input type="text" ${type === "texte" ? "" : 'inputmode="decimal"'} data-p="${ch}" data-t="${type}" value="${esc(t)}">${unite ? `<i>${unite}</i>` : ""}</span></label>`, mot) + (aide ? `<p class="aide">${aide}</p>` : "");
  }
  function infoAre() {
    const a = state.paie.are, c = Paie.controleAre(a);
    return c.erreur ? `<div class="boite rouge">${esc(c.erreur)}</div>`
      : `<p class="aide">${a.aj ? `Soit <strong>${C.fmtEur(a.aj * 30)}</strong> pour 30 jours sans travail. Comparez avec un mois complet indemnisé.` : "Ne saisissez pas le montant du mois : cherchez « allocation journalière » sur votre notification de droits."}</p>${c.alerte ? `<div class="boite orange">${esc(c.alerte)}</div>` : ""}`;
  }
  function textePaie() {
    const e = Paie.exemple(state);
    return e.brut ? `<p>Pour 10 h ordinaires : <strong>${C.fmtEur(e.brut)} brut</strong>${e.net ? `, soit environ ${C.fmtEur(e.net)} net` : ""}.</p>` : "<p>Aucun tarif n'est enregistré. Les montants ne peuvent pas être estimés.</p>";
  }
  async function ajouterVersion() {
    const r = await modal({ titre: "Nouveau barème", html: `${champM("v-du", "À partir du", `${+C.todayIso().slice(0, 4) + 1}-01-01`, "date")}<p class="aide">Les valeurs du dernier barème seront recopiées. Modifiez ensuite celles qui changent.</p>`, boutons: [["ok", "Ajouter", "prim"], ["non", "Annuler", "sec"]],
      lire: () => ({ du: val("v-du") }),
      valider: (v) => (!C.isIso(v.du) ? [{ id: "v-du", t: "Date invalide." }] : state.paie.profil.versions.some((x) => x.du === v.du) ? [{ id: "v-du", t: "Un barème existe déjà à cette date." }] : []) });
    if (!r || r.action !== "ok") return;
    const l = state.paie.profil.versions, date = r.valeurs.du;
    snapshot("barème"); l.push({ ...(l.filter((v) => v.du < date).pop() || l[l.length - 1]), du: date }); l.sort((a, b) => a.du.localeCompare(b.du));
    save(); render(); toast("Barème ajouté. Mettez à jour ses valeurs.", true);
  }

  // ------------------------------------------------------------ écran Réglages
  function champReglage(k, lab, type, aide, mot) {
    const v = state.settings[k];
    if (type === "oui") return `<label class="bascule"><input type="checkbox" data-s="${k}" ${v ? "checked" : ""}><span>${lab}</span></label>${aide ? `<p class="aide">${aide}</p>` : ""}`;
    const txt = type === "pct" ? numTxt(Math.round((+v || 0) * 1000) / 10) : type === "time" ? v : numTxt(v);
    return avecMot(`<label class="champ"><span>${lab}</span><span class="avec-unite"><input type="${type === "time" ? "time" : "text"}" ${type === "time" ? "" : 'inputmode="decimal"'} data-s="${k}" data-t="${type}" value="${esc(txt)}">${type === "pct" ? "<i>%</i>" : type === "eur" ? "<i>€</i>" : type === "h" ? "<i>h</i>" : type === "j" ? "<i>jours</i>" : type === "km" ? "<i>€/km</i>" : ""}</span></label>`, mot) + (aide ? `<p class="aide">${aide}</p>` : "");
  }
  const cleIndispo = (p) => JSON.stringify([p.du, p.au, p.motif || ""]);
  function vueReglages() {
    const f = state.paie.profil, n = aFaire().liste.length, code = !!lireCle(K_VERROU), quand = (d) => new Date(d).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const V = (v, k) => `v.${v.du}.${k}`;
    return `<input type="file" id="fichier-profil" accept=".json,application/json" hidden><input type="file" id="fichier" accept=".json,application/json" hidden>
    ${pli("r-paie", "Mon employeur et ma paie", `
      <div id="ex-paie">${textePaie()}</div>
      <div class="avec-mot"><button type="button" class="btn ${f.actif ? "sec" : "prim"} plein" data-act="assistant">${f.actif ? "Recréer le profil avec un bulletin" : "Créer mon profil avec un bulletin"}</button>${motBtn("profil")}</div>
      <button type="button" class="btn sec plein" data-act="importerProfil">Importer un fichier de profil</button>
      ${f.actif ? `<h3>Profil utilisé</h3>${champPaie("profil.nom", "Employeur", "texte")}
      ${champPaie("profil.lieux", "Autres noms et lieux de cet employeur", "texte", "Séparez-les par des virgules. Exemple : le nom d'un foyer ou d'un groupe.")}
      ${champPaie("profil.tous", "Tous mes remplacements sont chez cet employeur", "oui", "Cochez seulement si vous n'avez aucun autre employeur.")}
      ${champPaie("profil.pas", "Votre taux d'impôt", "pct", "", "pas")}
      ${champPaie("profil.cloture", "Dernier jour payé le mois même", "jour", "", "cloture")}` : `
      <h3>Sans profil</h3>${champReglage("taux", "Salaire brut par heure", "eur", "Sans prime de fin de contrat ni congés payés.", "horaire")}`}`,
      { info: f.actif ? esc(f.nom || "Profil utilisé") : state.settings.taux ? "Tarif simple" : "À compléter", ouvert: !f.actif })}
    ${pli("r-ft", "France Travail et ARE", `
      <label class="bascule"><input type="checkbox" data-inscrit="1" ${state.prefs.inscrit !== false ? "checked" : ""}><span>Je dois m'actualiser chaque mois</span></label>
      <p class="aide">Décochez seulement si vous n'êtes plus inscrit à France Travail. L'appli n'affichera plus ces rappels.</p>
      ${champPaie("are.aj", "Allocation chômage (ARE) pour UN jour", "eur", "", "are")}
      ${champPaie("are.sjr", "Salaire journalier de référence (SJR)", "eur", "", "sjr")}
      <div id="are-info">${infoAre()}</div>
      <p class="aide">Réglez les jours indemnisables de chaque mois dans l'onglet Paie, partie « Allocation chômage ».</p>`, { info: state.prefs.inscrit === false ? "Rappels désactivés" : state.paie.are.aj ? `${C.fmtEur(state.paie.are.aj)} par jour` : "ARE non renseignée" })}
    ${pli("r-faire", "Rappels", `<p>${n ? `Vous avez ${n} rappel${n > 1 ? "s" : ""} à traiter.` : "Vous n'avez aucun rappel à traiter."}</p><button type="button" class="btn sec plein" data-act="aller" data-val="afaire">Ouvrir les rappels</button><p class="aide">Vous pourrez aussi les ajouter au calendrier de votre téléphone.</p>`, { info: n ? `${n} à faire` : "À jour" })}
    ${pli("r-lieux", "Mes lieux et leurs tarifs", `
      <p class="aide">Facultatif : pour un taux ou un forfait différent selon le lieu.${f.actif ? ` Les tarifs indiqués ici ne s'appliquent pas à ${esc(f.nom || "l'employeur du profil")}.` : ""}</p>
      ${state.lieux.length ? `<div class="lieu-ligne entete" aria-hidden="true"><small>Lieu</small><small>€ / heure</small><small>€ / jour</small><span></span></div>` : ""}
      <div class="lieux">${state.lieux.map((l) => `<div class="lieu-ligne">
        <input type="text" value="${esc(l.nom)}" data-lieu="${esc(l.id)}" data-k="nom" aria-label="Nom du lieu">
        <input type="text" inputmode="decimal" value="${esc(numTxt(l.taux))}" data-lieu="${esc(l.id)}" data-k="taux" aria-label="Taux horaire de ${esc(l.nom || "ce lieu")}">
        <input type="text" inputmode="decimal" value="${esc(numTxt(l.forfait))}" data-lieu="${esc(l.id)}" data-k="forfait" aria-label="Forfait par jour de ${esc(l.nom || "ce lieu")}">
        <button type="button" class="rond" data-act="supLieu" data-val="${esc(l.id)}" aria-label="Supprimer ${esc(l.nom || "ce lieu")}">×</button></div>`).join("")}</div>
      <button type="button" class="btn sec plein" data-act="ajoutLieu">Ajouter un lieu</button>`, { info: state.lieux.length ? String(state.lieux.length) : "Aucun" })}
    ${pli("r-ind", "Mes indisponibilités", `
      <p class="aide">Les jours de congé, d'arrêt ou de formation sont retirés des jours disponibles.</p>
      ${state.indispo.map((p) => `<div class="indispo-ligne"><span>${C.dateCourte(p.du)}${p.au && p.au !== p.du ? " → " + C.dateCourte(p.au) : ""}${p.motif ? " · " + esc(p.motif) : ""}</span><button type="button" class="rond" data-act="supIndispo" data-val="${esc(cleIndispo(p))}" aria-label="Supprimer l'indisponibilité du ${C.dateCourte(p.du)}">×</button></div>`).join("")}
      <div class="ligne2"><label class="champ"><span>Du</span><input type="date" id="ind-du"></label><label class="champ"><span>Au</span><input type="date" id="ind-au"></label></div>
      <label class="champ"><span>Motif (facultatif)</span><input type="text" id="ind-motif"></label>
      <button type="button" class="btn sec plein" data-act="ajoutIndispo">Ajouter</button>`, { info: state.indispo.length ? String(state.indispo.length) : "Aucune" })}
    ${pli("r-data", "Sauvegardes et données", `
      <p>Vos données restent sur cet appareil : ${state.entries.length} intervention(s) et ${state.paie.contrats.length} contrat(s).</p>
      <button type="button" class="btn prim plein" data-act="sauvegarder">Faire une sauvegarde</button>
      <button type="button" class="btn sec plein" data-act="restaurer">Restaurer une sauvegarde</button>
      <button type="button" class="btn sec plein" data-act="csv">Exporter pour Excel (CSV)</button>
      <p class="aide">Pour changer de téléphone, faites une sauvegarde avec un mot de passe. Copiez le fichier sur le nouveau téléphone, puis touchez « Restaurer une sauvegarde ».</p>
      <button type="button" class="btn danger plein" data-act="toutEffacer">Tout effacer</button>`, { info: state.lastBackup ? `Dernière : ${C.dateCourte(state.lastBackup.slice(0, 10))}` : "Aucune sauvegarde" })}
    ${pli("r-code", "Code d'ouverture", Coffre.disponible() ? `
      <p>${code ? "Le code est demandé à l'ouverture et après une minute hors de l'appli." : "Vous pouvez demander un code pour cacher vos salaires et contrats quand quelqu'un d'autre utilise votre téléphone."}</p>
      <div class="boite orange sous">Le code cache l'écran, mais <strong>ne chiffre pas les données de l'appareil</strong>. Gardez aussi le verrouillage de votre téléphone. Si vous oubliez le code, vous devrez effacer les données de l'appli.</div>
      <button type="button" class="btn sec plein" data-act="code">${code ? "Changer le code" : "Choisir un code"}</button>
      ${code ? `<button type="button" class="btn danger plein" data-act="codeOter">Retirer le code</button>` : ""}` : "<p>Ce navigateur ne permet pas d'utiliser un code.</p>", { info: code ? "Actif" : "Aucun" })}
    ${pli("r-poub", "Annuler et corbeille", `
      <h3>Dernières actions</h3>
      ${histo.length ? `<ul>${histo.slice(-5).reverse().map((x) => `<li>${esc(x.label)}, ${quand(x.quand)}</li>`).join("")}</ul><button type="button" class="btn sec plein" data-act="annuler">Annuler la dernière : ${esc(histo[histo.length - 1].label)}</button>` : "<p>Vous n'avez aucune action à annuler.</p>"}
      <p class="aide">Vous pouvez annuler jusqu'à 20 actions tant que l'appli reste ouverte.</p>
      <h3>Corbeille</h3>
      ${state.corbeille.map((x) => `<div class="indispo-ligne"><span><b>${esc({ indispo: "Indisponibilité" }[x.type] || x.type[0].toUpperCase() + x.type.slice(1))}</b> : ${esc(x.lib)}<br><small>supprimé le ${quand(x.date)}</small></span><button type="button" class="chip" data-act="reprendre" data-val="${esc(x.cle)}" aria-label="Restaurer : ${esc(x.lib)}">Restaurer</button></div>`).join("") || "<p>La corbeille est vide.</p>"}
      <p class="aide">La corbeille garde jusqu'à 100 éléments pendant 30 jours. Elle n'est pas incluse dans les sauvegardes.</p>
      ${state.corbeille.length ? `<button type="button" class="btn danger plein" data-act="viderCorbeille">Vider la corbeille</button>` : ""}`, { info: state.corbeille.length ? `${state.corbeille.length} dans la corbeille` : "" })}
    ${pli("r-inst", "Installer sur le téléphone", `
      ${standalone ? "<p>L'appli est installée sur cet appareil.</p>" : `
      <p><strong>iPhone (Safari)</strong> : bouton Partager, puis « Sur l'écran d'accueil ».</p>
      <p><strong>Android (Chrome)</strong> : menu ⋮, puis « Installer l'application » ou « Ajouter à l'écran d'accueil ».</p>
      <p class="aide">Une fois installée, l'appli s'ouvre comme les autres et marche sans connexion.</p>`}`)}
    ${pli("r-expert", "Mode expert : calculs détaillés", `
      <div class="boite orange sous">Ces réglages changent les calculs. Modifiez-les seulement avec un bulletin ou une information de la paie.</div>
      <h3>Profil de paie</h3>
      ${champPaie("profil.actif", "Utiliser ce profil", "oui")}
      ${f.actif ? "" : champPaie("profil.nom", "Employeur", "texte") + champPaie("profil.lieux", "Autres noms et lieux", "texte") + champPaie("profil.tous", "Tous mes remplacements sont chez cet employeur", "oui") + champPaie("profil.pas", "Votre taux d'impôt", "pct", "", "pas") + champPaie("profil.cloture", "Dernier jour payé le mois même", "jour", "", "cloture")}
      ${champPaie("profil.ifc", "Prime de fin de contrat", "pct", "", "ifc")}
      ${champPaie("profil.cp", "Congés payés", "pct", "", "cp")}
      ${champPaie("profil.tauxNet", "Net avant impôt ÷ brut", "pct", "", "tauxnet")}
      ${champPaie("profil.tauxImposable", "Net imposable ÷ brut", "pct", "", "imposable")}
      <div class="avec-mot"><h3>Barèmes</h3>${motBtn("bareme")}</div>
      ${f.versions.map((v, i) => pli(`bar-${v.du}`, `À partir du ${C.dateCourte(v.du)}`, `
        ${champPaie(V(v, "horaire"), "Salaire brut par heure", "eur", "0 = utiliser le point, le coefficient et le SMIC ci-dessous.", "horaire")}
        ${champPaie(V(v, "dimEur"), "Supplément par heure, dimanche et férié", "eur", "", "dimanche")}
        ${champPaie(V(v, "ptsDim"), "Points par heure, dimanche et férié", "pts")}
        ${champPaie(V(v, "nuit"), "Supplément par heure de nuit", "eur", "", "nuit")}
        ${champPaie(V(v, "point"), "Valeur du point", "eur", "", "point")}${champPaie(V(v, "coef"), "Coefficient", "nb")}
        ${champPaie(V(v, "base"), "Heures par mois", "h", "", "base")}
        ${champPaie(V(v, "smic"), "SMIC horaire", "eur", "", "smic")}
        ${champPaie(V(v, "sujetion"), "Indemnité de sujétion", "pct", "", "sujetion")}
        ${champPaie(V(v, "revalo"), "Revalorisation par mois", "eur", "", "revalo")}
        ${f.versions.length > 1 ? `<button type="button" class="lien" data-act="supVersion" data-val="${v.du}">Supprimer ce barème</button>` : ""}`, { ouvert: i === f.versions.length - 1 })).join("")}
      <button type="button" class="btn sec plein" data-act="ajoutVersion">Ajouter un barème</button>
      <h3>ARE</h3>
      ${champPaie("are.jours", "Jours indemnisables par défaut", "j", "Ce nombre s'applique aux mois non réglés dans l'onglet Paie.", "jours")}
      <h3>Autres employeurs</h3>
      ${f.actif ? `<p class="aide">Ces tarifs ne s'appliquent pas à ${esc(f.nom || "l'employeur du profil")}.</p>${champReglage("taux", "Salaire brut par heure", "eur", "Le tarif d'un lieu ou d'une intervention passe en priorité.")}` : ""}
      ${champReglage("forfait", "Forfait par jour remplacé", "eur", "", "forfait")}
      <div class="avec-mot"><p class="aide">Indemnités ajoutées pour ces employeurs :</p>${motBtn("autres")}</div>
      <div class="ligne2">${champPaie("autres.ifc", "Fin de contrat", "pct")}${champPaie("autres.cp", "Congés payés", "pct")}</div>
      ${champReglage("majSam", "Majoration du samedi", "pct")}
      ${champReglage("majDim", "Majoration du dimanche", "pct")}
      ${champReglage("majFer", "Majoration des jours fériés", "pct", "Pour un 1er mai travaillé, indiquez le taux doublé dans l'intervention. Vérifiez le montant avec la paie.")}
      ${champReglage("majNuit", "Majoration des heures de nuit", "pct", "S'ajoute à celle du jour.")}
      ${champReglage("ik", "Indemnité kilométrique", "km")}
      <h3>Règles de calcul et alertes</h3>
      <div class="ligne2">${champReglage("nuitDeb", "Nuit : début", "time")}${champReglage("nuitFin", "Nuit : fin", "time")}</div>
      ${champReglage("seuilJour", "Heures pour compter une journée entière", "h")}
      ${champReglage("demiJours", "Compter des demi-journées en dessous", "oui", "Si cette option est désactivée, toute journée travaillée compte pour 1 jour.")}
      ${champReglage("maxJour", "Alerte au-delà de (par jour)", "h")}
      ${champReglage("refHebdo", "Durée de référence par semaine", "h")}
      ${champReglage("maxHebdo", "Alerte au-delà de (par semaine)", "h")}
      ${champReglage("delaiPaie", "Alerte si non payé après", "j")}
      ${champReglage("alsace", "Alsace-Moselle (Vendredi saint et 26 décembre fériés)", "oui")}`)}
    <p class="aide centre">Version ${VERSION}</p>`;
  }

  // ------------------------------------------------------------ écran Aide
  function vueAide() {
    const P = (k, t, c, o) => pli("h-" + k, t, c, o);
    return P("demarrer", "Commencer", `<ol><li>Notez chaque remplacement dans <strong>Saisir</strong>, dès que vous le connaissez.</li><li>Ouvrez <strong>Planning</strong> pour voir quand vous travaillez la prochaine fois.</li><li>Ajoutez un contrat pour chaque CDD.</li><li>À la fin du mois, suivez les 3 étapes de l'onglet <strong>Paie</strong>.</li><li>Quand vous recevez un bulletin, recopiez-le : il remplace l'estimation.</li><li>Faites souvent une sauvegarde.</li></ol>
      <button type="button" class="btn sec plein" data-act="accueil">Répondre aux 3 questions de départ</button>`, { ouvert: true })
    + P("planning", "Lire mon planning", `
      <p>Le grand encadré montre votre prochain remplacement sans « à confirmer », même s'il commence dans quelques minutes. Pendant un remplacement, l'appli affiche aussi son heure de fin.</p>
      <p><strong>À confirmer :</strong> si l'employeur n'a pas encore confirmé, cochez « Pas encore confirmé par l'employeur » dans Saisir. Ce remplacement sera affiché à part. Touchez « C'est confirmé » dès que vous avez sa réponse.</p>
      <p><strong>Rien de noté :</strong> vous n'êtes pas forcément libre. Vérifiez vos messages et vos contrats. L'appli signale les contrats sans horaire à venir, mais pas les jours oubliés si d'autres jours sont déjà notés.</p>
      <p><strong>Combien je vais gagner :</strong> la partie « Ce que le travail prévu devrait rapporter » estime le brut et le net de vos remplacements prévus, avec le mois de paie probable. Les remplacements à confirmer sont signalés. Ces estimations ne servent jamais pour la déclaration à France Travail. Le SMIC légal est appliqué automatiquement si votre barème est plus bas. Un nouveau barème est encore nécessaire si la valeur du point ou votre coefficient change.</p>
      <p><strong>Après le travail :</strong> touchez « Fait comme prévu », « Modifier » ou « Annulé ». Un remplacement resté « Prévu » ne compte pas dans votre fin de mois.</p>
      <p>Le planning signale les horaires qui se chevauchent, un repos de moins de 11 h et le travail pendant une indisponibilité. Vérifiez que la date et l'heure de l'appareil sont justes. En voyage dans un autre fuseau horaire, le temps restant affiché peut être faux.</p>`)
    + P("mots", "Comprendre les mots", Object.entries(Guide.MOTS).sort((a, b) => a[1].t.localeCompare(b[1].t, "fr")).map(([k, m]) => pli("mot-" + k, m.t, motTexte(k))).join(""))
    + P("saisir", "Saisir vite", `
      <p>Choisissez la date et le lieu. Pour le temps de travail, utilisez <strong>Horaires</strong> (début, fin et pause), <strong>Nombre d'heures</strong> (sans horaires) ou <strong>Journée</strong> (jour payé sans heures). Touchez ensuite Enregistrer.</p>
      <p>Après l'enregistrement, la date est effacée pour éviter un doublon. Le lieu et les horaires restent affichés. Touchez « Même jour » ou « Jour suivant » pour continuer.</p>
      <p>Vous pouvez écrire les heures ainsi : 7h30, 7:30, 7,5 ou 450min.</p>
      <p>Pour une période, cochez « Plusieurs jours ». Indiquez la date de fin et les jours de la semaine. Les jours fériés sont inclus, sauf si vous décochez cette option.</p>
      <p>Si l'appli se ferme avant l'enregistrement, elle garde votre saisie pendant 7 jours.</p>`)
    + P("paie", "Fin de mois et France Travail", `
      <p>L'onglet Paie montre ce que vous <strong>déclarez</strong> (le mois où vous avez travaillé) et ce que vous <strong>recevez</strong> (le mois de la paie). Un travail payé plus tard n'est donc déclaré qu'une fois.</p>
      <p>Les chiffres à recopier s'affichent seulement quand le mois est terminé et complet. Après votre actualisation, touchez « J'ai déjà validé sur France Travail ». L'appli pourra alors signaler les oublis, les écarts et les justificatifs manquants.</p>
      <p>Exemple : 35 h 40 et 20 h 30 font 56 h 10 au total. Les heures à recopier sont 35 h et 20 h, soit 55 h, car les minutes sont retirées sur chaque ligne.</p>
      <p>Les heures faites après minuit comptent au lendemain. Pour un travail en internat, saisissez les heures <strong>payées</strong> si elles sont différentes du temps de présence.</p>
      <p>L'appli ne calcule pas les heures supplémentaires, le 1er mai, les absences, la maladie, les acomptes et les frais. Dans ces cas, utilisez le montant donné par la paie.</p>
      <p>${lienExterne("espace", "Mon espace France Travail")}<br>${lienExterne("ft", "Site de France Travail")}<br>${lienExterne("cumul", "Règles de cumul de l'Unédic")}</p>`)
    + P("jours", "Jours, week-ends et jours fériés", `
      <p>Vous pouvez saisir un remplacement le week-end ou un jour férié. L'appli reconnaît les samedis, les dimanches et les 11 jours fériés. Vous pouvez ajouter ceux d'Alsace-Moselle dans Réglages.</p>
      <p>Une date compte au plus pour 1 jour, même avec plusieurs remplacements. En automatique, l'appli compte 1 jour à partir de ${C.fmtNb(state.settings.seuilJour)} h${state.settings.demiJours ? " et une demi-journée en dessous" : ", et aussi 1 jour en dessous"}. Vous pouvez aussi choisir 1, ½ ou 0.</p>
      <p>Dans le calendrier, une nuit de 22 h à 6 h compte sur le jour où elle commence. Pour la paie, les heures après minuit comptent au lendemain.</p>`)
    + P("controle", "Ce que l'appli vérifie", `<ul>
      <li>Les heures illisibles, une pause trop longue ou une fin le lendemain.</li>
      <li>Les doublons et les horaires qui se chevauchent.</li>
      <li>Moins de 11 h de repos, plus de 6 h sans pause ou plus de ${C.fmtNb(state.settings.maxJour)} h par jour.</li>
      <li>Plus de ${C.fmtNb(state.settings.refHebdo)} h ou ${C.fmtNb(state.settings.maxHebdo)} h par semaine, ou 7 jours de travail dans la semaine.</li>
      <li>Les erreurs entre le statut et la date, ou le travail pendant une indisponibilité.</li>
      <li>Les retards de paie, les écarts de déclaration et les justificatifs manquants.</li></ul>`)
    + P("donnees", "Vos données", `
      <p>Elles restent sur cet appareil. Vous n'avez pas besoin de compte et l'appli n'envoie rien. Utilisez une sauvegarde pour changer de téléphone ou récupérer vos données en cas de perte.</p>
      <p>Protégez vos sauvegardes avec un mot de passe. L'export Excel (CSV) n'est pas protégé et ne peut pas servir à restaurer l'appli.</p>
      <p>Après une suppression, regardez dans Réglages, « Annuler et corbeille ».</p>
      <p>Les montants sont des estimations. Comparez-les avec vos bulletins.</p>`);
  }

  // ------------------------------------------------------------ fenêtres, messages
  // lire() : valeurs des champs. valider(valeurs) : erreurs [{ id, t }] ; la fenêtre reste alors ouverte.
  let modalResolve = null, modalInfo = null;
  let retour = null, dernierClic = null;
  const champsModal = () => Object.fromEntries([...document.querySelectorAll("#modal input[id]:not([type=password]), #modal select[id]")].map((c) => [c.id, c.type === "checkbox" || c.type === "radio" ? c.checked : c.value]));
  // Derrière une fenêtre ou l'écran du code, le reste de la page ne doit pas être accessible
  function fixerInerte() {
    for (const s of [".top", "#bandeau", "#vue", ".nav"]) $(s).inert = verrouille || !!modalResolve;
    $("#modal").inert = verrouille; $("#toast").inert = verrouille;
  }
  function modal({ titre, html, boutons, lire, valider, cle, sig }) {
    return new Promise((resolve) => {
      const m = $("#modal"), actif = document.activeElement;
      if (actif && actif !== document.body && !actif.closest("#modal")) retour = signature(actif);
      else if (dernierClic) retour = dernierClic; // Safari ne donne pas le focus aux boutons touchés
      m.innerHTML = `<div class="fond" data-mclose="1"></div><div class="fenetre" role="dialog" aria-modal="true" aria-labelledby="m-titre">
        <h2 id="m-titre" tabindex="-1">${esc(titre)}</h2><div id="m-erreurs" class="boite rouge" role="alert" hidden></div><div class="m-corps">${html}</div>
        <div class="m-actions">${boutons.map(([k, l, c]) => `<button type="button" class="btn ${c}" data-m="${k}">${l}</button>`).join("")}</div>
        <div class="m-quitter" role="alert" hidden></div></div>`;
      m.hidden = false; document.body.classList.add("bloque");
      history.pushState({ modal: 1 }, "");
      modalInfo = { lire, valider, cle, sig: sig || "", titre, depart: lire ? JSON.stringify(lire()) : null };
      if (aReprendre && cle && aReprendre.cle === cle) { // saisie retrouvée après une fermeture
        const x = aReprendre; aReprendre = null;
        let note = "Les activités ont changé depuis cette saisie. Recommencez à partir des données actuelles.";
        if (x.sig === (sig || "")) {
          for (const [id, v] of Object.entries(x.champs || {})) { const c = document.getElementById(id); if (c && m.contains(c)) { if (typeof v === "boolean") c.checked = v; else c.value = v; } }
          note = "Votre saisie a été retrouvée. Vérifiez-la, puis enregistrez.";
        }
        $(".m-corps").insertAdjacentHTML("afterbegin", `<div class="boite orange sous">${note}</div>`);
        noter(); noterMaintenant(); oterCle(x.k); orphelins = orphelins.filter((z) => z.k !== x.k); renderBandeau();
      }
      modalResolve = (action) => {
        const valeurs = lire && action ? lire() : null;
        m.hidden = true; m.innerHTML = ""; document.body.classList.remove("bloque"); modalResolve = null; modalInfo = null; fixerInerte(); noterMaintenant();
        resolve(lire ? (action ? { action, valeurs } : null) : action);
        setTimeout(rafraichir, 400);
        setTimeout(() => { if (!modalResolve && !verrouille && document.activeElement === document.body && !refocaliser(retour)) $("#titre").focus({ preventScroll: true }); }, 60);
      };
      fixerInerte();
      // on commence en haut de la fenêtre, pas sur le bouton du bas
      $("#m-titre").focus({ preventScroll: true }); $(".fenetre").scrollTop = 0;
    });
  }
  const modalModifie = () => !!(modalInfo && modalInfo.lire && JSON.stringify(modalInfo.lire()) !== modalInfo.depart);
  function demanderQuitter() {
    const q = $(".m-quitter"); if (!q || !q.hidden) return;
    q.innerHTML = `<p><strong>Fermer sans enregistrer ?</strong><br>Ce que vous avez saisi ici sera perdu.</p>
      <button type="button" class="btn prim" data-mq="rester">Continuer la saisie</button><button type="button" class="btn danger" data-mq="quitter">Fermer sans enregistrer</button>`;
    q.hidden = false; $(".m-actions").hidden = true;
    q.scrollIntoView({ block: "end" }); $('[data-mq="rester"]').focus();
  }
  function resterDansModal() {
    const q = $(".m-quitter"); if (!q) return;
    q.hidden = true; q.innerHTML = ""; $(".m-actions").hidden = false;
    const c = $("#modal [aria-invalid]") || $("#modal .m-corps input, #modal .m-corps select"); if (c) { c.focus({ preventScroll: true }); c.scrollIntoView({ block: "center" }); }
  }
  function effacerErreur(el) {
    el.removeAttribute("aria-invalid"); el.removeAttribute("aria-describedby");
    const x = document.getElementById("err-" + el.id); if (x) x.remove();
    const n = document.querySelectorAll("#modal [aria-invalid]").length, z = $("#m-erreurs");
    if (z) { z.hidden = !n; z.textContent = n ? `${nPoints(n)} à corriger ci-dessous.` : ""; }
  }
  function montrerErreurs(l) {
    document.querySelectorAll("#modal [aria-invalid]").forEach(effacerErreur);
    for (const e of l) {
      const c = document.getElementById(e.id);
      if (!c || c.hasAttribute("aria-invalid")) continue;
      const x = document.createElement("span"); x.className = "err-champ"; x.id = "err-" + e.id; x.textContent = e.t;
      c.setAttribute("aria-invalid", "true"); c.setAttribute("aria-describedby", x.id); c.insertAdjacentElement("afterend", x);
    }
    const z = $("#m-erreurs"); const libres = l.filter((e) => !e.id); z.hidden = false; z.textContent = libres.length ? libres.map((e) => e.t).join(" ") : `${nPoints(l.length)} à corriger ci-dessous.`;
    const p = $("#modal [aria-invalid]");
    if (p) { p.focus({ preventScroll: true }); (p.closest(".champ") || p).scrollIntoView({ block: "center" }); }
  }
  // Fermer : on revient d'abord dans l'historique (bouton retour d'Android), puis on résout
  let enAttente = null;
  async function fermerModal(action, sansDemander) {
    const info = modalInfo;
    if (!modalResolve || enAttente) return; // un double appui ne recule pas deux fois
    if ((action == null || action === "non") && !sansDemander && modalModifie()) { demanderQuitter(); return; }
    if (info.occupe && action !== "non" && action != null) return;
    if (action === "ok" && info.valider) {
      let l = info.valider(info.lire());
      if (l && l.then) { // contrôle qui prend un instant (mot de passe, code)
        const z = $(".m-actions"), b = $('[data-m="ok"]'), txt = b.textContent;
        info.occupe = true; b.textContent = "Un instant…"; b.setAttribute("aria-disabled", "true"); $(".m-corps").inert = true;
        try { l = await l; } catch (e) { l = [{ t: "Cela n'a pas fonctionné. Réessayez." }]; }
        info.occupe = false;
        if (modalInfo !== info || enAttente) return; // fenêtre fermée entre-temps
        if (z) { b.textContent = txt; b.removeAttribute("aria-disabled"); $(".m-corps").inert = false; }
      }
      if (l.length) { montrerErreurs(l); return; }
    }
    if (history.state && history.state.modal) await new Promise((res) => { enAttente = { action, res }; history.back(); });
    else modalResolve(action);
  }
  window.addEventListener("popstate", () => {
    if (!modalResolve) {
      enAttente = null;
      const v = location.hash.slice(1) || "saisir";
      if (TITRES[v] && v !== ui.vue) montrerVue(v, ui.defile[v]);
      return;
    }
    const p = enAttente; enAttente = null;
    if (verrouille || (!p && modalModifie())) { history.pushState({ modal: 1 }, ""); if (!verrouille) demanderQuitter(); return; } // retour du téléphone
    modalResolve(p ? p.action : null);
    if (p) p.res();
    const v = location.hash.slice(1) || "saisir"; // plusieurs retours d'un coup
    if (!p && TITRES[v] && v !== ui.vue) montrerVue(v, ui.defile[v]);
  });

  let toastTimer = null;
  function toast(msg, avecAnnuler) {
    const t = $("#toast");
    t.innerHTML = `<span>${esc(msg)}</span>${avecAnnuler && histo.length ? '<button type="button" class="lien" data-act="annuler">Annuler</button>' : ""}`;
    t.hidden = false; t.classList.add("vu");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.classList.remove("vu"); t.hidden = true; }, avecAnnuler ? 8000 : 4500);
  }

  // ------------------------------------------------------------ fichiers
  async function partagerOuTelecharger(nom, contenu, type) {
    const blob = new Blob([contenu], { type });
    if (mobile && navigator.canShare && typeof File === "function") {
      const f = new File([blob], nom, { type });
      if (navigator.canShare({ files: [f] })) {
        try { await navigator.share({ files: [f], title: nom }); return true; }
        catch (e) { if (e && e.name === "AbortError") return false; }
      }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nom; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return true;
  }
  // Le fichier est prêt avant l'appui : sur iPhone, le partage doit suivre directement le geste
  let fichierPret = null;
  async function proposerFichier({ titre, html, bouton, nom, contenu, type }) {
    fichierPret = { nom, contenu, type };
    const x = await modal({ titre, html: `${html}<button type="button" class="btn prim plein" data-act="prendreFichier">${bouton || "Enregistrer le fichier"}</button>`, boutons: [["non", "Fermer", "sec"]] });
    fichierPret = null;
    return x === "fait";
  }
  async function sauvegarder() {
    const dispo = Coffre.disponible();
    let motDePasse = "";
    const r = await modal({ titre: "Sauvegarder mes données", html: `
      <p>Cette sauvegarde contient vos interventions, salaires, contrats et déclarations. <strong>Protégez-la avec un mot de passe.</strong></p>
      ${dispo ? `${champM("s-mdp", "Mot de passe (au moins 8 caractères)", "", "password", 'autocomplete="new-password"')}
      ${champM("s-mdp2", "Écrivez-le une deuxième fois", "", "password", 'autocomplete="new-password"')}
      <label class="bascule"><input type="checkbox" id="s-voir" data-voir="1"><span>Afficher le mot de passe</span></label>
      <div class="boite orange"><strong>Conservez ce mot de passe en lieu sûr.</strong> Si vous l'oubliez, personne ne pourra rouvrir cette sauvegarde.</div>
      <label class="bascule"><input type="checkbox" id="s-sans"><span>Ne pas protéger ce fichier (déconseillé)</span></label>`
        : `<div class="boite orange">Ce navigateur ne peut pas protéger le fichier. Toute personne qui l'ouvre pourra lire vos données.</div><input type="checkbox" id="s-sans" checked hidden>`}`,
      boutons: [["ok", "Préparer la sauvegarde", "prim"], ["non", "Annuler", "sec"]],
      lire: () => ({ a: val("s-mdp"), b: val("s-mdp2"), sans: val("s-sans") }),
      valider: (v) => {
        if (v.sans) return [];
        motDePasse = document.getElementById("s-mdp").value;
        if (motDePasse.length < 8) return [{ id: "s-mdp", t: "Choisissez au moins 8 caractères." }];
        return document.getElementById("s-mdp2").value === motDePasse ? [] : [{ id: "s-mdp2", t: "Les deux mots de passe sont différents." }];
      } });
    if (!r || r.action !== "ok") return false;
    const protege = !r.valeurs.sans, { corbeille, ...donnees } = state;
    let contenu = JSON.stringify({ ...donnees, app: "suivi-remplacements", exporte: new Date().toISOString() });
    if (protege) {
      toast("Protection du fichier en cours…");
      try { contenu = JSON.stringify(await Coffre.chiffrer(contenu, motDePasse)); }
      catch (e) { await modal({ titre: "Sauvegarde impossible", html: "<p>Le fichier n'a pas pu être protégé. Aucune sauvegarde n'a été créée.</p>", boutons: [["ok", "Compris", "prim"]] }); return false; }
      motDePasse = "";
    }
    const ok = await proposerFichier({ titre: "La sauvegarde est prête", nom: `remplacements-sauvegarde-${C.todayIso()}.json`, contenu, type: "application/json",
      html: protege ? "<p>Le fichier est protégé. Enregistrez-le ailleurs que sur ce téléphone, par exemple sur un ordinateur, une clé USB ou votre espace de stockage personnel.</p>"
        : `<div class="boite rouge sous">Ce fichier n'est pas protégé. Évitez de l'envoyer par mail ou de le laisser sur un appareil partagé.</div>` });
    if (!ok) return false;
    state.lastBackup = new Date().toISOString(); save(); if (["reglages", "afaire"].includes(ui.vue)) render();
    toast("Sauvegarde préparée. Vérifiez que le fichier est bien enregistré.");
    return true;
  }
  async function exporterCsv() {
    if (!state.entries.length) { toast("Rien à exporter pour l'instant."); return; }
    await proposerFichier({ titre: "Exporter pour Excel", html: `<div class="boite orange sous">Ce fichier n'est pas protégé. Il contient vos lieux de travail et vos salaires. Il ne peut pas servir à restaurer l'appli.</div>`, bouton: "Enregistrer pour Excel",
      nom: `remplacements-${C.todayIso()}.csv`, contenu: C.csv(state, calculer(state)), type: "text/csv;charset=utf-8" });
  }
  async function restaurer(file) {
    let obj;
    try { obj = JSON.parse(await file.text()); } catch (e) { await modal({ titre: "Fichier illisible", html: "<p>Ce fichier n'est pas une sauvegarde valide.</p>", boutons: [["ok", "Compris", "prim"]] }); return; }
    if (Coffre.estChiffre(obj)) {
      let clair = null;
      const q = await modal({ titre: "Sauvegarde protégée", html: `<p>Écrivez le mot de passe choisi pour cette sauvegarde.</p>${champM("r-mdp", "Mot de passe", "", "password", 'autocomplete="off"')}
        <label class="bascule"><input type="checkbox" id="s-voir" data-voir="1"><span>Afficher le mot de passe</span></label>`,
        boutons: [["ok", "Ouvrir la sauvegarde", "prim"], ["non", "Annuler", "sec"]], lire: () => ({ m: val("r-mdp") }),
        valider: async () => { clair = await Coffre.dechiffrer(obj, document.getElementById("r-mdp").value); return clair == null ? [{ id: "r-mdp", t: "Mot de passe incorrect ou fichier abîmé." }] : []; } });
      if (!q || q.action !== "ok" || clair == null) return;
      try { obj = JSON.parse(clair); } catch (e) { obj = null; }
    }
    if (obj && obj.app === "suivi-remplacements-profil") { await appliquerProfil(obj); return; }
    const err = C.validerSauvegarde(obj) || Paie.validerPaie(obj.paie);
    if (err) { await modal({ titre: "Restauration impossible", html: `<p>${esc(err)}</p>`, boutons: [["ok", "Compris", "prim"]] }); return; }
    const r = await modal({ titre: "Restaurer la sauvegarde", html: `<p>Le fichier contient <strong>${obj.entries.length} intervention(s)</strong>${obj.exporte ? ` (sauvegarde du ${C.dateCourte(obj.exporte.slice(0, 10))})` : ""}. Cet appareil en a ${state.entries.length}.</p>
      <p><strong>Fusionner</strong> garde tout et ajoute ce qui manque. <strong>Remplacer</strong> efface ce qui est sur cet appareil.</p>`,
      boutons: [["fusion", "Fusionner", "prim"], ["remplacer", "Remplacer", "danger"], ["non", "Annuler", "sec"]] });
    if (r === "fusion") {
      snapshot("restauration");
      const f = C.fusionner(state, obj); state = preparer({ ...state, ...f.state, paie: obj.paie ? Paie.fusionner(state.paie, obj.paie) : state.paie }); illisible = false; save(); render();
      toast(`${f.ajout} ajoutée(s), ${f.maj} mise(s) à jour.`, true);
    } else if (r === "remplacer") {
      const ok = await modal({ titre: "Vraiment remplacer ?", html: `<p>Les ${state.entries.length} intervention(s) de cet appareil seront remplacées par celles du fichier.</p>`, boutons: [["ok", "Remplacer", "danger"], ["non", "Annuler", "sec"]] });
      if (ok !== "ok") return;
      snapshot("restauration");
      // une ancienne sauvegarde sans partie « paie » n'efface pas les contrats ni le profil
      state = preparer({ ...blank(), ...obj, rev: state.rev, corbeille: state.corbeille, paie: obj.paie || state.paie });
      delete state.exporte; illisible = false; save(); render(); toast("Sauvegarde restaurée.", true);
    }
  }
  async function toutEffacer() {
    const r = await modal({ titre: "Tout effacer ?", html: `<p>Les ${state.entries.length} intervention(s), vos contrats, bulletins, déclarations, lieux, indisponibilités, réglages, brouillons, votre corbeille et votre code seront effacés de cet appareil.</p><p>Faites d'abord une sauvegarde si vous voulez pouvoir revenir en arrière.</p>`,
      boutons: [["sauver", "Sauvegarder d'abord", "prim"], ["ok", "Tout effacer", "danger"], ["non", "Annuler", "sec"]] });
    if (r === "sauver") { if (await sauvegarder()) toast("Sauvegarde préparée. Vérifiez le fichier avant de tout effacer."); return; }
    if (r !== "ok") return;
    const r2 = await modal({ titre: "Dernière confirmation", html: "<p>Cette action ne peut pas être annulée.</p>", boutons: [["ok", "Effacer définitivement", "danger"], ["non", "Annuler", "sec"]] });
    if (r2 !== "ok") return;
    viderAppareil(); render(); toast("Tout a été effacé.");
  }
  // Efface aussi les brouillons, les copies de secours et le code, qui ne sont pas dans les données principales
  function viderAppareil() {
    state = { ...blank(), rev: state.rev }; histo = []; orphelins = []; illisible = false; avisConflit = false; ui.ouverts = {}; ui.repris = false;
    try { Object.keys(localStorage).filter((k) => k.startsWith(KEY + ".")).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* stockage refusé */ }
    save(); poser(nouveauBrouillon()); noterMaintenant();
  }

  // ------------------------------------------------------------ code d'ouverture
  const K_VERROU = KEY + ".verrou", K_ESSAIS = KEY + ".essais";
  let cacheDepuis = 0;
  const ecran = document.createElement("div"); ecran.id = "verrou"; ecran.hidden = true; document.body.appendChild(ecran);
  // Vérifie le code. Renvoie null s'il est bon, sinon un message.
  let essaiEnCours = false;
  async function essayerCode(code) {
    const v = lireCle(K_VERROU); if (!v) return null;
    if (essaiEnCours) return "Vérification en cours…";
    let e = lireCle(K_ESSAIS) || {}, t = Date.now();
    const n = +e.n || 0, reste = Math.min((+e.jusqu || 0) - t, Coffre.attente(n) * 1000);
    if (reste > 0) return `Trop d'essais. Réessayez dans ${reste > 90000 ? `${Math.ceil(reste / 60000)} min` : `${Math.ceil(reste / 1000)} s`}.`;
    essaiEnCours = true;
    const bon = await Coffre.verifierCode(code, v);
    essaiEnCours = false;
    if (bon) { oterCle(K_ESSAIS); return null; }
    const a = Coffre.attente(n + 1);
    try { localStorage.setItem(K_ESSAIS, JSON.stringify({ n: n + 1, jusqu: Date.now() + a * 1000 })); } catch (x) { /* stockage plein */ }
    return a ? `Code incorrect. Attendez ${a >= 120 ? `${Math.round(a / 60)} min` : `${a} s`} avant de réessayer.` : "Code incorrect.";
  }
  function verrouiller() {
    verrouille = true; document.body.classList.add("cache"); ecran.hidden = false; fixerInerte();
    ecran.innerHTML = `<form class="v-boite" role="dialog" aria-modal="true" aria-labelledby="v-titre"><h1 id="v-titre">Mes remplacements</h1>
      <label class="champ"><span>Votre code</span><input id="v-code" type="password" inputmode="numeric" autocomplete="off" maxlength="12" aria-describedby="v-err"></label>
      <p id="v-err" class="err-champ" role="alert"></p>
      <button type="submit" class="btn prim plein">Ouvrir</button><button type="button" class="lien" data-v="oubli">Code oublié ?</button></form>`;
    $("#v-code").focus();
  }
  function deverrouiller() {
    verrouille = false; ecran.hidden = true; ecran.innerHTML = ""; document.body.classList.remove("cache"); fixerInerte();
    if (modalResolve) $("#m-titre").focus({ preventScroll: true });
    else { if (!$("#vue").firstElementChild || vueAffichee !== ui.vue) render(); else { renderBandeau(); rafraichir(); } $("#titre").focus({ preventScroll: true }); }
  }
  ecran.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if ($("#v-efface")) {
      if ($("#v-efface").value.trim().toUpperCase() !== "EFFACER") { $("#v-err").textContent = "Écrivez EFFACER pour confirmer."; return; }
      if (modalResolve) modalResolve(null);
      viderAppareil(); $("#vue").innerHTML = ""; deverrouiller(); toast("Tout a été effacé. Vous pouvez restaurer une sauvegarde dans Réglages.");
      return;
    }
    const c = $("#v-code"), m = await essayerCode(c.value);
    if (!verrouille) return;
    if (m == null) deverrouiller();
    else if ($("#v-err")) { $("#v-err").textContent = m; if (m !== "Vérification en cours…") c.value = ""; c.focus(); }
  });
  ecran.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-v]"); if (!b) return;
    if (b.dataset.v === "retour") { verrouiller(); return; }
    ecran.innerHTML = `<form class="v-boite" role="dialog" aria-modal="true" aria-labelledby="v-titre"><h1 id="v-titre">Code oublié</h1>
      <p>Personne ne peut retrouver ce code. Pour rouvrir l'appli, vous devez <strong>effacer toutes les données de cet appareil</strong>. Vous pourrez ensuite restaurer une sauvegarde.</p>
      <p>Sans sauvegarde, vos données seront perdues.</p>
      <label class="champ"><span>Pour confirmer, écrivez EFFACER</span><input id="v-efface" type="text" autocomplete="off" autocapitalize="characters" aria-describedby="v-err"></label>
      <p id="v-err" class="err-champ" role="alert"></p>
      <button type="button" class="btn prim plein" data-v="retour">Revenir au code</button><button type="submit" class="btn danger plein">Tout effacer</button></form>`;
    $("#v-titre").tabIndex = -1; $("#v-titre").focus();
  });
  const champsCode = `${champM("c-1", "Nouveau code (6 à 12 chiffres)", "", "password", 'inputmode="numeric" maxlength="12" autocomplete="off"')}${champM("c-2", "Écrivez-le une deuxième fois", "", "password", 'inputmode="numeric" maxlength="12" autocomplete="off"')}`;
  async function changerCode(retirer) {
    const existe = !!lireCle(K_VERROU); let neuf = null;
    const r = await modal({ titre: retirer ? "Retirer le code" : existe ? "Changer le code" : "Choisir un code", html: `
      ${existe ? champM("c-0", "Code actuel", "", "password", 'inputmode="numeric" maxlength="12" autocomplete="off"') : `<p>Le code sera demandé à l'ouverture et après une minute hors de l'appli.</p>
        <div class="boite orange sous"><strong>Faites d'abord une sauvegarde.</strong> En cas d'oubli, vous devrez effacer les données de l'appli. Le code cache l'écran, mais ne chiffre pas les données. Gardez aussi le verrouillage de votre téléphone.</div>`}
      ${retirer ? "<p>L'appli s'ouvrira ensuite sans code. Toute personne qui utilise cet appareil déverrouillé pourra voir vos données.</p>" : champsCode}`,
      boutons: [["ok", retirer ? "Retirer le code" : "Enregistrer le code", retirer ? "danger" : "prim"], ["non", "Annuler", "sec"]],
      lire: () => ({ a: val("c-0"), b: val("c-1"), c: val("c-2") }),
      valider: async (v) => {
        if (!retirer) {
          if (!/^\d{6,12}$/.test(v.b)) return [{ id: "c-1", t: "Choisissez entre 6 et 12 chiffres." }];
          if (/^(\d)\1+$/.test(v.b) || "01234567890123".includes(v.b) || "98765432109876".includes(v.b)) return [{ id: "c-1", t: "Ce code est trop facile à deviner." }];
          if (v.b !== v.c) return [{ id: "c-2", t: "Les deux codes sont différents." }];
        }
        if (existe) { const m = await essayerCode(v.a); if (m) return [{ id: "c-0", t: m }]; }
        if (!retirer) neuf = await Coffre.creerCode(v.b);
        return [];
      } });
    if (!r || r.action !== "ok") return;
    try { if (retirer) localStorage.removeItem(K_VERROU); else localStorage.setItem(K_VERROU, JSON.stringify(neuf)); }
    catch (e) { toast("Le code n'a pas pu être enregistré."); return; }
    if (ui.vue === "reglages") render();
    toast(retirer ? "Le code a été retiré." : "Le code a été enregistré. Conservez-le en lieu sûr.");
  }

  // ------------------------------------------------------------ événements
  document.addEventListener("click", async (ev) => {
    const cible = ev.target.closest("button, summary, a"); if (cible && !cible.closest("#modal, #verrou, #toast")) dernierClic = signature(cible);
    const su = ev.target.closest("summary"); if (su && su.parentNode.dataset.d) { ui.ouverts[su.parentNode.dataset.d] = !su.parentNode.open; return; }
    const mq = ev.target.closest("[data-mq]"); if (mq) { if (mq.dataset.mq === "rester") resterDansModal(); else fermerModal(null, true); return; }
    const mb = ev.target.closest("[data-m]"); if (mb) { fermerModal(mb.dataset.m); return; }
    if (ev.target.closest("[data-mclose]")) { fermerModal(null); return; }
    const nav = ev.target.closest(".nav button"); if (nav) { aller(nav.dataset.vue); return; }
    const ed = ev.target.closest("[data-edit]");
    if (ed) {
      const e = state.entries.find((x) => x.id === ed.dataset.edit);
      if (e) { if (modalResolve) await fermerModal(null); if (draft.id === e.id || await remplacer(() => brouillonDepuis(e))) aller("saisir"); }
      return;
    }
    const sg = ev.target.closest("[data-seg]");
    if (sg) {
      const k = sg.dataset.seg, v = sg.dataset.val;
      if (k === "moisMode") { ui.moisMode = v; render(); return; }
      if (k === "mode") { const avant = draft.mode; draft.mode = v; if (v === "jour") draft.jours = draft.jours === 0.5 ? 0.5 : 1; else if (avant === "jour") draft.jours = null; autoStatut(); }
      else if (k === "pause") { if (v === "autre") { draft.pauseAutre = true; } else { draft.pauseAutre = false; draft.pause = +v; } }
      else if (k === "jours") draft.jours = v === "auto" ? null : +v;
      else if (k === "statut") { draft.statut = v; draft.statutTouche = true; }
      render(); return;
    }
    const b = ev.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act, val = b.dataset.val;
    switch (act) {
      case "jour": draft.date = C.addDays(C.todayIso(), +val); autoStatut(); render(); break;
      case "jsem": draft.joursSem[+val] = !draft.joursSem[+val]; render(); break;
      case "jsemPreset": draft.joursSem = val.split("").map((c) => c === "1"); render(); break;
      case "heures": draft.heures = val; render(); break;
      case "details": draft.details = !draft.details; render(); break;
      case "enregistrer": enregistrer(); break;
      case "abandon": if (await remplacer(() => nouveauBrouillon())) { ui.repris = false; noterMaintenant(); render(); } break;
      case "planOk": changerStatut(val, "confirmation", (e) => { e.aConfirmer = false; }, "Remplacement confirmé."); break;
      case "planFait": changerStatut(val, "remplacement effectué", (e) => { e.statut = "Effectué"; e.aConfirmer = false; }, "Remplacement noté comme effectué."); break;
      case "planNon": {
        const e = state.entries.find((x) => x.id === val); if (!e) { render(); break; }
        const x = await modal({ titre: "Ce remplacement est annulé ?", html: `<p>${C.dateLongue(e.date)}${e.lieu ? " · " + esc(e.lieu) : ""}</p><p>Il restera dans le journal comme annulé. Ses heures ne seront pas comptées.</p>`, boutons: [["ok", "Oui, il est annulé", "danger"], ["non", "Revenir", "sec"]] });
        if (x === "ok") changerStatut(val, "annulation du remplacement", (z) => { z.statut = "Annulé"; z.aConfirmer = false; }, "Remplacement annulé.");
        break;
      }
      case "planContrat": {
        const c = state.paie.contrats.find((x) => x.id === val); if (!c) { render(); break; }
        const t = C.todayIso(), jour = c.du > t ? c.du : t;
        if (await remplacer(() => ({ ...nouveauBrouillon(jour), lieu: c.lieu, contratId: c.id, debut: "", fin: "" }))) { autoStatut(); aller("saisir"); }
        break;
      }
      case "planPlus": ui.semaines += 4; render(); break;
      case "planMois": ui.paie = C.todayIso().slice(0, 7); ui.moisMode = "mois"; aller("mois"); break;
      case "encore": poser(nouveauBrouillon(val)); render(); { const z = $('[data-f="debut"], [data-f="heures"], [data-f="lieu"]'); if (z) z.focus({ preventScroll: true }); } break;
      case "accueil": accueil(); break;
      case "accueilPasser": state.prefs = { ...state.prefs, accueilVu: true }; save(); render(); break;
      case "assistant": assistantBulletin(); break;
      case "contratSaisie": if (C.isIso(draft.date)) await editerContrat("", { lieu: draft.lieu.trim(), du: draft.date, au: draft.repeter && draft.au >= draft.date ? draft.au : draft.date }); break;
      case "moisPaie": confirmerMoisPaie(val); break;
      case "mot": {
        const z = b.closest(".avec-mot"), x = z.nextElementSibling, ouvert = x && x.classList.contains("mot-txt");
        if (ouvert) x.remove(); else z.insertAdjacentHTML("afterend", `<div class="mot-txt" role="note"><strong>${Guide.MOTS[val].t}</strong>${motTexte(val)}</div>`);
        b.setAttribute("aria-expanded", String(!ouvert)); break;
      }
      case "masquer": state.prefs = { ...state.prefs, ignores: { ...(state.prefs.ignores || {}), [val]: true } }; save(); render(); toast("Rappel masqué. Vous pouvez le réafficher en bas de l'écran."); break;
      case "demasquer": state.prefs = { ...state.prefs, ignores: {} }; save(); render(); break;
      case "agenda": if (await partagerOuTelecharger("rappels-france-travail.ics", Paie.agenda(), "text/calendar;charset=utf-8")) toast("Fichier créé. Ouvrez-le avec votre calendrier."); break;
      case "prendreFichier": {
        if (!fichierPret || b.disabled) break;
        b.disabled = true;
        const f = fichierPret, ok = await partagerOuTelecharger(f.nom, f.contenu, f.type);
        b.disabled = false; if (ok && modalResolve) await fermerModal("fait"); break;
      }
      case "reprendreSaisie": reprendreSaisie(val); break;
      case "jeterSaisie": { const x = await modal({ titre: "Supprimer cette saisie ?", html: "<p>Elle n'a pas été enregistrée. Vous ne pourrez pas la récupérer.</p>", boutons: [["ok", "Supprimer", "danger"], ["non", "Garder", "sec"]] }); if (x === "ok") { oterCle(val); orphelins = orphelins.filter((z) => z.k !== val); renderBandeau(); } break; }
      case "code": changerCode(false); break;
      case "codeOter": changerCode(true); break;
      case "reprendre": { const m = reprendre(val); render(); toast(m || "Élément restauré.", !m); break; }
      case "viderCorbeille": { const x = await modal({ titre: "Vider la corbeille ?", html: `<p>${state.corbeille.length} élément(s) seront supprimés définitivement. Vous ne pourrez plus annuler vos dernières actions.</p>`, boutons: [["ok", "Vider la corbeille", "danger"], ["non", "Annuler", "sec"]] }); if (x === "ok") { state.corbeille = []; histo = []; save(); render(); toast("Corbeille vidée."); } break; }
      case "dupliquer": { const copie = { ...draft, id: null, createdAt: null, repeter: false, statutTouche: false, date: C.addDays(draft.date, 1) }; if (!(await remplacer(copie, true))) break; autoStatut(); render(); toast("Copie prête : vérifiez la date puis enregistrez."); break; }
      case "supprimer": {
        const r = await modal({ titre: "Supprimer cette intervention ?", html: `<p>${C.dateLongue(draft.date)}${draft.lieu ? " · " + esc(draft.lieu) : ""}</p>`, boutons: [["ok", "Supprimer", "danger"], ["non", "Annuler", "sec"]] });
        if (r === "ok") { snapshot("suppression de l'intervention"); const e = state.entries.find((x) => x.id === draft.id); if (e) jeter("intervention", e.id, `${e.lieu || "Intervention"}, ${C.dateCourte(e.date)}`, e); state.entries = state.entries.filter((x) => x.id !== draft.id); save(); poser(nouveauBrouillon()); noterMaintenant(); aller("journal"); toast("Intervention supprimée.", true); }
        break;
      }
      case "annuler": annuler(); break;
      case "conflitVu": avisConflit = false; renderBandeau(); break;
      case "copieSecours": for (const k of copies()) await partagerOuTelecharger(`remplacements-copie-${k.split(".").pop()}.txt`, localStorage.getItem(k), "text/plain"); break;
      case "premierPoint": { const p = $("#vue .al .bloq"); if (p) { for (let z = p.closest("details"); z; z = z.parentNode.closest("details")) { z.open = true; if (z.dataset.d) ui.ouverts[z.dataset.d] = true; } p.tabIndex = -1; setTimeout(() => { p.focus({ preventScroll: true }); p.scrollIntoView({ block: "center" }); }, 80); } break; }
      case "paieMois": ui.paie = Paie.decaler(ui.paie, +val); render(); window.scrollTo(0, 0); break;
      case "voirPaie": ui.paie = val; if (ui.vue === "paie") { render(); window.scrollTo(0, 0); } else aller("paie"); break;
      case "bulletin": saisirBulletin(val); break;
      case "contrat": editerContrat(val); break;
      case "contratDepuis": { const u = Paie.unites(state).find((x) => x.key === val); if (u) editerContrat("", { lieu: u.nom === "(sans employeur)" ? "" : u.nom, du: u.du, au: u.au }); break; }
      case "declarer": noterDeclaration(); break;
      case "annulerDecl": {
        const r = await modal({ titre: "Effacer ce suivi ?", html: "<p>Seule la note dans l'appli est effacée. Votre déclaration à France Travail ne change pas.</p>", boutons: [["ok", "Effacer", "danger"], ["non", "Annuler", "sec"]] });
        if (r === "ok") { snapshot("suivi effacé"); const d = state.paie.declarations[ui.paie]; if (d) jeter("déclaration", ui.paie, nomMois(ui.paie), d); delete state.paie.declarations[ui.paie]; save(); render(); toast("Suivi effacé.", true); }
        break;
      }
      case "copierDecl": copierDeclaration(); break;
      case "importerProfil": { let f = $("#fichier-profil"); if (!f) { aller("reglages"); f = $("#fichier-profil"); } f.click(); break; }
      case "ajoutVersion": ajouterVersion(); break;
      case "supVersion": { const v = state.paie.profil.versions.find((x) => x.du === val); if (!v) { render(); break; } const r = await modal({ titre: "Supprimer ce barème ?", html: `<p>Barème à partir du ${C.dateCourte(v.du)}. Les estimations concernées utiliseront un autre barème.</p>`, boutons: [["ok", "Supprimer", "danger"], ["non", "Annuler", "sec"]] }); if (r === "ok" && state.paie.profil.versions.length > 1) { snapshot("suppression du barème"); jeter("barème", v.du, `à partir du ${C.dateCourte(v.du)}`, v); state.paie.profil.versions = state.paie.profil.versions.filter((x) => x.du !== val); save(); render(); toast("Barème supprimé.", true); } break; }
      case "aller": aller(val); break;
      case "filtre": ui.filtre = val; render(); break;
      case "moisPrec": if (ui.moisMode === "annee") ui.y--; else if (--ui.m < 1) { ui.m = 12; ui.y--; } render(); break;
      case "moisSuiv": if (ui.moisMode === "annee") ui.y++; else if (++ui.m > 12) { ui.m = 1; ui.y++; } render(); break;
      case "versMois": ui.m = +val; ui.moisMode = "mois"; render(); break;
      case "jourCal": jourCalendrier(val); break;
      case "payerMois": payerMois(); break;
      case "ajoutLieu": snapshot("ajout d'un lieu"); state.lieux.push({ id: uid(), nom: "", taux: "", forfait: "" }); save(); render(); { const ins = document.querySelectorAll('[data-k="nom"]'); if (ins.length) ins[ins.length - 1].focus(); } break;
      case "supLieu": { const l = state.lieux.find((x) => x.id === val); const r = l && l.nom ? await modal({ titre: `Retirer « ${esc(l.nom)} » ?`, html: "<p>Les interventions déjà saisies gardent ce nom ; elles repasseront au taux habituel.</p>", boutons: [["ok", "Retirer", "danger"], ["non", "Annuler", "sec"]] }) : "ok"; if (r === "ok") { snapshot("suppression du lieu"); if (l && (l.nom || l.taux || l.forfait)) jeter("lieu", l.id, l.nom || "sans nom", l); state.lieux = state.lieux.filter((x) => x.id !== val); save(); render(); toast("Lieu supprimé.", true); } break; }
      case "ajoutIndispo": {
        const du = $("#ind-du").value, au = $("#ind-au").value || du;
        if (!C.isIso(du)) { toast("Indiquez au moins la date de début."); break; }
        if (au < du) { toast("La date de fin est avant la date de début."); break; }
        snapshot("ajout d'une indisponibilité"); state.indispo.push({ du, au, motif: $("#ind-motif").value.trim() }); state.indispo.sort((a, b) => a.du.localeCompare(b.du)); save(); render(); toast("Indisponibilité ajoutée.", true); break;
      }
      case "supIndispo": { const x = state.indispo.find((p) => cleIndispo(p) === val); if (!x) { render(); break; } snapshot("suppression de l'indisponibilité"); jeter("indispo", val, `${C.dateCourte(x.du)}${x.motif ? ", " + x.motif : ""}`, x); state.indispo = state.indispo.filter((p) => cleIndispo(p) !== val); save(); render(); toast("Indisponibilité supprimée.", true); break; }
      case "sauvegarder": sauvegarder(); break;
      case "restaurer": { let f = $("#fichier"); if (!f) { aller("reglages"); f = $("#fichier"); } f.click(); break; }
      case "csv": exporterCsv(); break;
      case "toutEffacer": toutEffacer(); break;
      case "installVu": state.prefs = { ...state.prefs, installVu: true }; save(); break;
      case "aide": aller("aide"); break;
      case "recharger": location.reload(); break;
    }
  });
  function autoStatut() {
    if (draft.statutTouche || draft.id) return;
    draft.statut = Planning.statutAuto(draft, draft.date);
  }
  document.addEventListener("input", (ev) => {
    const el = ev.target;
    if (el.hasAttribute("aria-invalid")) effacerErreur(el);
    if (el.dataset.f) {
      const k = el.dataset.f;
      if (k === "recherche") { ui.recherche = el.value; const pos = el.selectionStart; render(); const s = $(".recherche"); if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch (e) {} } return; }
      if (el.type === "checkbox") return; // géré par change
      draft[k] = el.value;
      if (["date", "debut", "fin"].includes(k)) autoStatut();
      if (k === "date") { const au = $('[data-f="au"]'); if (au) au.min = el.value; }
      majApercu();
      if (["date", "debut", "fin"].includes(k)) { const sg = document.querySelectorAll('[data-seg="statut"]'); sg.forEach((b) => { const on = b.dataset.val === draft.statut; b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1; }); }
      return;
    }
    if (el.dataset.lieu != null) {
      const l = state.lieux.find((x) => x.id === el.dataset.lieu); if (!l) return;
      if (el.dataset.k === "nom") { l.nom = el.value; save(); } // les tarifs sont vérifiés à la fin de la saisie
      return;
    }
    if (modalInfo && modalInfo.cle && el.closest("#modal")) noter();
  });
  document.addEventListener("change", async (ev) => {
    const el = ev.target;
    if (el.id === "fichier-profil" && el.files && el.files[0]) { const f = el.files[0]; el.value = ""; await lireProfil(f); return; }
    if (el.dataset.voir) { document.querySelectorAll("#modal input[autocomplete$=password], #modal #r-mdp").forEach((c) => { c.type = el.checked ? "text" : "password"; }); return; }
    if (el.dataset.inscrit) { state.prefs = { ...state.prefs, inscrit: el.checked }; save(); render(); toast("Réglage enregistré."); return; }
    if (el.dataset.j) { // jours indemnisables d'un seul mois
      const mk = el.dataset.j, n = parseNum(el.value);
      if (n !== "" && (!Number.isInteger(n) || n < 0 || n > 31)) { await refuser("Indiquez un nombre entier entre 0 et 31."); return; }
      snapshot("jours indemnisables"); const pm = { ...state.paie.are.parMois };
      if (n === "" || n === state.paie.are.jours) delete pm[mk]; else pm[mk] = n;
      state.paie.are.parMois = pm; save(); render(); toast(`Jours indemnisables enregistrés pour ${nomMois(mk)}.`, true); return;
    }
    if (el.dataset.p) {
      const ch = el.dataset.p, t = el.dataset.t, [o] = cheminPaie(ch);
      if (!o) { render(); toast("Ce barème a été supprimé dans une autre fenêtre."); return; }
      const poserValeur = (v) => (st) => { const [x, k] = cheminPaie(ch, st); if (x) x[k] = v; };
      if (el.type === "checkbox") { await changerReglage({ faire: poserValeur(el.checked), toujours: true }); return; }
      if (t === "texte") { await changerReglage({ faire: poserValeur(el.value.trim()) }); return; }
      let v = parseNum(el.value); if (v === "") v = 0;
      const c = Paie.controleValeur(ch, v);
      if (c.erreur) { await refuser(c.erreur); return; }
      if (ch === "are.aj" || ch === "are.sjr") { // montant du mois saisi pour un jour ?
        const e = v > (ch === "are.aj" ? Paie.ARE_MAX : Paie.SJR_MAX) ? Paie.controleAre({ [ch.slice(4)]: v }).erreur : null;
        if (e) { await refuser(e); return; }
        if (ch === "are.aj" && v > Paie.ARE_CONFIRMER && !(await confirmerAre(v))) { render(); return; }
      }
      await changerReglage({ faire: poserValeur(t === "pct" ? Math.round(v * 1e4) / 1e6 : v), alerte: c.alerte });
      return;
    }
    if (el.id === "fichier" && el.files && el.files[0]) { await restaurer(el.files[0]); el.value = ""; return; }
    if (el.dataset.f && el.type === "checkbox") { draft[el.dataset.f] = el.checked; if (el.dataset.f === "repeter" && el.checked && !draft.au) draft.au = ""; render(); return; }
    if (el.dataset.s) {
      const k = el.dataset.s, t = el.dataset.t;
      let v;
      if (el.type === "checkbox") v = el.checked;
      else if (t === "time") v = el.value || C.DEFAULT_SETTINGS[k];
      else {
        v = parseNum(el.value); if (v === "") v = 0;
        const c = Paie.controleValeur("s." + k, v);
        if (c.erreur) { await refuser(c.erreur); return; }
        const n = t === "pct" ? v / 100 : v;
        await changerReglage({ faire: (st) => { st.settings[k] = n; }, alerte: c.alerte }); return;
      }
      await changerReglage({ faire: (st) => { st.settings[k] = v; } }); return;
    }
    if (el.dataset.lieu != null && el.dataset.k !== "nom") {
      const id = el.dataset.lieu, k = el.dataset.k, v = parseNum(el.value), c = v === "" ? {} : Paie.controleValeur("s." + k, v);
      if (c.erreur) { await refuser(c.erreur); return; }
      await changerReglage({ faire: (st) => { const l = st.lieux.find((x) => x.id === id); if (l) l[k] = v; }, alerte: c.alerte }); return;
    }
    if (el.dataset.lieu != null && el.dataset.k === "nom") {
      const noms = state.lieux.map((l) => l.nom.trim().toLowerCase()).filter(Boolean);
      if (new Set(noms).size !== noms.length) toast("Deux lieux portent le même nom : seul le premier sera utilisé.");
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && modalResolve && !verrouille) { fermerModal(null); return; }
    const radio = ev.target.closest && ev.target.closest(".seg [role=radio]");
    if (radio && ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(ev.key)) { // flèches dans un groupe de choix
      const l = [...radio.parentNode.children], i = l.indexOf(radio);
      const n = ev.key === "Home" ? 0 : ev.key === "End" ? l.length - 1 : (i + (ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : -1) + l.length) % l.length;
      ev.preventDefault(); l[n].focus(); l[n].click(); return;
    }
    const zone = verrouille ? ecran : modalResolve ? $(".fenetre") : null;
    if (ev.key === "Tab" && zone) { // la touche Tab reste dans la fenêtre
      const l = [...zone.querySelectorAll("button, input, select, textarea, a[href], summary")].filter((x) => x.offsetParent && !x.disabled && !x.closest("[inert]"));
      if (!l.length) return;
      const premier = l[0], dernier = l[l.length - 1], a = document.activeElement;
      if (!zone.contains(a) || (ev.shiftKey && (a === premier || !l.includes(a)))) { ev.preventDefault(); (ev.shiftKey ? dernier : premier).focus(); }
      else if (!ev.shiftKey && a === dernier) { ev.preventDefault(); premier.focus(); }
    }
  });
  // ordinateur : avertir avant de fermer l'onglet pendant une saisie
  window.addEventListener("beforeunload", (ev) => { noterMaintenant(); if (!mobile && modalModifie()) ev.preventDefault(); });

  // ------------------------------------------------------------ démarrage
  // page gardée en cache par une ancienne version : Planning prend la place de Réglages, qui passe en haut
  if (!$("#btn-reglages")) {
    const b = document.createElement("button"), n = $('.nav [data-vue="reglages"]');
    b.type = "button"; b.id = "btn-reglages"; b.dataset.act = "aller"; b.dataset.val = "reglages"; b.setAttribute("aria-label", "Réglages"); b.innerHTML = ico("reglages");
    $("#aide").before(b); n.dataset.vue = "planning"; n.innerHTML = `${ico("mois")}Planning`; $(".nav").prepend(n);
  }
  // Nouvelle ouverture : le planning d'abord, même si l'icône installée pointe encore vers Saisir. Simple rechargement : même écran.
  let froid = true; try { froid = !sessionStorage.getItem("onglet"); } catch (e) { /* stockage refusé */ }
  const h = location.hash.slice(1); if (TITRES[h] && !(froid && h === "saisir")) ui.vue = h;
  if (premiereVisite()) ui.vue = "saisir"; // l'accueil s'y trouve
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  history.replaceState({ vue: ui.vue }, "", "#" + ui.vue);
  $("#titre").tabIndex = -1;
  $("#aide").addEventListener("click", () => aller("aide"));
  setInterval(actualiserPlanning, 15e3);
  // le jour change si l'appli reste ouverte (minuit) : on rafraîchit au retour
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      noterMaintenant(); cacheDepuis = Date.now();
      if (lireCle(K_VERROU)) { document.body.classList.add("cache"); ecran.hidden = false; } // masquer les données dans la liste des applis
      return;
    }
    if (!verrouille) {
      const duree = Date.now() - cacheDepuis;
      if (lireCle(K_VERROU) && (duree > 60e3 || duree < 0)) verrouiller();
      else { document.body.classList.remove("cache"); ecran.hidden = true; }
    }
    if (draft.auto && !draft.id && !saisieModifiee() && draft.date !== C.todayIso()) { poser(nouveauBrouillon()); if (ui.vue === "saisir") aRafraichir = true; } // minuit est passé
    recevoir();
    // de retour après une longue absence, et rien en cours : on montre le planning
    if (Date.now() - cacheDepuis > 30 * 60e3 && cacheDepuis && !verrouille && !modalResolve && !saisieModifiee() && !champActif() && ["saisir", "journal", "mois"].includes(ui.vue) && !premiereVisite()) aller("planning");
    if (ui.vue !== "saisir") { aRafraichir = true; rafraichir(); } });
  // données enregistrées par une autre fenêtre (iPhone : parfois signalées seulement au retour dans l'appli)
  window.addEventListener("storage", (ev) => { if (ev.key === KEY) recevoir(); });
  window.addEventListener("focus", recevoir);
  window.addEventListener("pageshow", recevoir);
  window.addEventListener("pagehide", noterMaintenant);
  document.addEventListener("pointerdown", () => { appuye = true; }, true);
  for (const n of ["pointerup", "pointercancel"]) document.addEventListener(n, () => { appuye = false; setTimeout(rafraichir, 400); }, true);
  document.addEventListener("focusout", () => setTimeout(rafraichir, 400));
  retrouverBrouillons();
  if (lireCle(K_VERROU)) verrouiller(); else render();

  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      reg.addEventListener("updatefound", () => {
        const w = reg.installing;
        w && w.addEventListener("statechange", () => {
          if (w.state === "installed" && navigator.serviceWorker.controller) {
            const t = $("#toast"); t.innerHTML = '<span>Nouvelle version disponible.</span><button type="button" class="lien" data-act="recharger">Mettre à jour</button>'; t.hidden = false; t.classList.add("vu");
          }
        });
      });
    }).catch(() => {});
  }
  window.__app = { get state() { return state; }, get draft() { return draft; }, render };
})();
