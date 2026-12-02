// Tests du moteur de paie, avec des chiffres entièrement fictifs : node tests/paie.test.js
const C = require("../core.js"), P = require("../paie.js");
const LEGAL = P.SMIC_LEGAL.splice(0); // les chiffres fictifs ci-dessous supposent un SMIC choisi dans le barème ; remis plus bas
let ok = 0, ko = 0, n = 0;
const eq = (nom, g, x) => { if (JSON.stringify(g) === JSON.stringify(x)) ok++; else { ko++; console.log(`ÉCHEC ${nom}\n  obtenu  : ${JSON.stringify(g)}\n  attendu : ${JSON.stringify(x)}`); } };
const vrai = (nom, g) => eq(nom, !!g, true);
const V = { du: "2030-01-01", point: 4, coef: 400, base: 160, sujetion: 0.1, smic: 12, revalo: 160, ptsDim: 2, nuit: 0 };
const profil = { actif: true, nom: "Emploi Test", lieux: "Foyer Bleu; École Verte", tous: false, cloture: 20, ifc: 0.1, cp: 0.1, tauxNet: 0.77, tauxImposable: 0.8, pas: 0.05, versions: [V] };
const E = (o) => ({ id: "e" + ++n, createdAt: n, lieu: "Emploi Test", statut: "Effectué", mode: "heures", heures: 10, pause: 0, jours: null, ...o });
const K = (o) => ({ id: "k" + ++n, lieu: "Emploi Test", numero: "N" + n, du: "2030-04-01", au: "2030-04-30", ifc: true, paiement: "", reels: {}, ...o });
const S = (entries, contrats, plus) => ({ settings: { ...C.DEFAULT_SETTINGS, taux: 20, maxJour: 24 }, lieux: [], indispo: [], entries, paie: { profil, contrats: contrats || [], ...(plus || {}) } });
const al = (l, t) => l.some((a) => a.t.includes(t));

// arrondis
eq("demi-centime", [P.r2(64.125), P.r2(31.415), P.r2(412.295), P.r2(1.005), P.r2(-1.005)], [64.13, 31.42, 412.3, 1.01, -1.01]);
eq("sans centimes ni minutes", [P.ent(833.89), P.ent(44.5), P.ent(241), P.ent(0.1 + 0.7 + 0.2)], [833, 44, 241, 1]);
// bulletin
const b = P.bulletin(profil, [{ date: "2030-04-02", h: 10, dim: 0, nuit: 0 }]);
eq("bulletin 10 h", [b.base, b.sujetion, b.smic, b.revalo, b.salaire, b.ifc, b.cp, b.brut, b.declarer], [100, 10, 10, 10, 130, 13, 14.3, 157.3, 144.3]);
const bd = P.bulletin(profil, [{ date: "2030-04-07", h: 10, dim: 4, nuit: 0 }]);
eq("4 h de dimanche", [bd.dimanche, bd.salaire], [32, 162]);
eq("sans indemnité de fin de contrat", (({ ifc, cp }) => [ifc, cp])(P.bulletin(profil, [{ date: "2030-04-02", h: 10, dim: 0, nuit: 0 }], false)), [0, 13]);
eq("pas de complément SMIC négatif", P.salaire({ ...V, smic: 5 }, 10, 0, 0).smic, 0);
const deux = { ...profil, versions: [V, { ...V, du: "2031-01-01", point: 5, smic: 13 }] };
eq("nouveau barème à sa date", [P.versionPour(deux, "2030-12-31").point, P.versionPour(deux, "2031-01-01").point], [4, 5]);
// découpage à minuit (30/04/2030 = mardi ; 01/05 férié)
const sg = P.segments(E({ mode: "horaires", date: "2030-04-30", debut: "22:00", fin: "06:00" }), C.DEFAULT_SETTINGS);
eq("nuit de fin de mois", sg.map((x) => [x.date, x.h, x.dim, x.nuit]), [["2030-04-30", 2, 0, 2], ["2030-05-01", 6, 6, 6]]);
const sp = P.segments(E({ mode: "horaires", date: "2030-04-02", debut: "20:00", fin: "04:00", pause: 60 }), C.DEFAULT_SETTINGS);
eq("pause au prorata", sp.map((x) => x.h), [3.5, 3.5]);
eq("fin à minuit pile", P.segments(E({ mode: "horaires", date: "2030-04-02", debut: "16:00", fin: "00:00" }), C.DEFAULT_SETTINGS).length, 1);
// échéances
eq("échéances de février", P.echeances("2030-02"), { ouverture: "2030-02-26", cloture: "2030-03-15", justificatif: "2030-03-31", fin: "2030-02-28" });
eq("échéances de décembre", [P.echeances("2030-12").cloture, P.echeances("2030-12").justificatif], ["2031-01-15", "2031-01-31"]);
// employeur reconnu malgré l'écriture
const pn = P.normaliser({ profil });
eq("employeur", ["emploi-test", "ÉCOLE verte", "foyer bleu", "Autre", ""].map((l) => P.employeur(pn, l).profil), [true, true, true, false, false]);
eq("tous les lieux", P.employeur(P.normaliser({ profil: { ...profil, tous: true } }), "Autre").profil, true);

// mois travaillé et mois payé
const st = S([E({ date: "2030-04-29" }), E({ date: "2030-04-10" })], [K({ id: "a", du: "2030-04-29", au: "2030-04-29" }), K({ id: "b", du: "2030-04-10", au: "2030-04-10" })]);
let m = P.bilan(st, "2030-04", "2030-05-02");
eq("les deux contrats déclarés en avril", m.lignes.map((l) => [l.du, l.au, l.h, l.brut, l.estime]), [["2030-04-10", "2030-04-10", 10, 144, true], ["2030-04-29", "2030-04-29", 10, 144, true]]);
eq("un seul payé en avril", [m.payees.map((u) => u.id), P.bilan(st, "2030-05", "2030-05-02").payees.map((u) => u.id)], [["b"], ["a"]]);
eq("rien à déclarer en mai", P.bilan(st, "2030-05", "2030-06-02").lignes, []);
eq("total exact et total saisi", [m.total.declarer, m.total.saisi], [288.6, 288]);
st.paie.contrats[1].paiement = "2030-06";
eq("mois de paiement imposé", P.bilan(st, "2030-06", "2030-06-02").payees.map((u) => u.id), ["b"]);
// contrat à cheval + nuit au changement de mois
m = P.bilan(S([E({ mode: "horaires", date: "2030-04-30", debut: "22:00", fin: "06:00" })], [K({ id: "n", du: "2030-04-30", au: "2030-04-30" })]), "2030-05", "2030-06-02");
eq("heures après minuit en mai", m.lignes.map((l) => [l.du, l.au, l.h]), [["2030-05-01", "2030-05-01", 6]]);
vrai("1er mai signalé", al(m.unites[0].alertes, "1er mai"));
vrai("nuit sans majoration signalée", al(m.unites[0].alertes, "aucune majoration"));
m = P.bilan(S([E({ date: "2030-04-30" }), E({ date: "2030-05-02" })], [K({ du: "2030-04-28", au: "2030-05-05" })]), "2030-04", "2030-06-02");
eq("période limitée au mois", [m.lignes[0].du, m.lignes[0].au, m.lignes[0].h], ["2030-04-28", "2030-04-30", 10]);
vrai("contrat sur deux mois signalé", al(m.unites[0].alertes, "plusieurs mois"));
// bulletin réel : il remplace l'estimation, sans s'y ajouter
const reel = { heures: 12, brut: 200, ifc: 15, cp: 17, netAvant: 154, netPaye: 146 };
m = P.bilan(S([E({ date: "2030-04-10" })], [K({ reels: { "2030-04": reel } })]), "2030-04", "2030-05-02");
eq("bulletin prioritaire", [m.lignes.length, m.lignes[0].h, m.lignes[0].brut, m.lignes[0].estime, m.total.netPaye], [1, 12, 185, false, 146]);
vrai("écart d'heures signalé", al(m.unites[0].alertes, "Heures différentes"));
eq("bulletin sans saisie", P.bilan(S([], [K({ reels: { "2030-04": reel } })]), "2030-04", "2030-05-02").total.heures, 12);
// contrats simultanés
const c1 = K({ id: "c1", du: "2030-04-06", au: "2030-04-15" }), c2 = K({ id: "c2", du: "2030-04-08", au: "2030-04-08" });
m = P.bilan(S([E({ date: "2030-04-08" })], [c1, c2]), "2030-04", "2030-05-02");
vrai("choix du contrat demandé", m.unites.some((u) => al(u.alertes, "plusieurs contrats")));
eq("choix explicite", P.bilan(S([E({ date: "2030-04-08", contratId: "c2" })], [c1, c2]), "2030-04", "2030-05-02").unites.map((u) => [u.id, u.h]), [["c2", 10]]);
const r12 = { "2030-04": reel };
m = P.bilan(S([E({ date: "2030-04-08" })], [{ ...c1, reels: r12 }, { ...c2, reels: r12 }]), "2030-04", "2030-05-02");
eq("pas de double comptage avec les bulletins", m.total.heures, 24);
vrai("heures non ajoutées signalées", al(m.alertes, "non ajoutées"));
vrai("chevauchement signalé", al(m.alertes, "se chevauchent"));
// autres cas
m = P.bilan(S([E({ date: "2030-04-10", lieu: "Autre" })], [K({})]), "2030-04", "2030-05-02");
vrai("même employeur sous un autre nom ?", m.unites.some((u) => al(u.alertes, "double comptage")));
const autre = P.bilan(S([E({ date: "2030-04-10", lieu: "Autre" })]), "2030-04", "2030-05-02");
eq("autre employeur inclus", [autre.lignes[0].nom, autre.lignes[0].brut], ["Autre", 222]);
vrai("sans contrat : bloquant", autre.bloquants > 0);
eq("net inconnu pour un autre employeur", autre.total.netPartiel, true);
m = P.bilan(S([E({ date: "2030-04-10", mode: "jour", heures: "", jours: 1 })], [K({})]), "2030-04", "2030-05-02");
vrai("jour sans heures signalé", al(m.unites[0].alertes, "sans nombre d'heures"));
m = P.bilan(S([E({ date: "2030-04-29", statut: "Prévu" }), E({ date: "2030-04-11", statut: "Annulé" })], [K({})]), "2030-04", "2030-04-28");
eq("prévu et annulé non déclarés", [m.lignes.length, m.total.prevues, m.phase], [0, 10, "ouverte"]);
vrai("mois non terminé", al(m.alertes, "pas terminé"));
vrai("contrat vide signalé", P.bilan(S([], [K({})]), "2030-04", "2030-05-02").vides.length === 1);
vrai("barème d'une année passée", al(P.bilan(S([E({ date: "2031-01-10" })], [K({ du: "2031-01-10", au: "2031-01-10" })]), "2031-01", "2031-02-02").unites[0].alertes, "Barème de 2030"));
vrai("heures supplémentaires", al(P.bilan(S([0, 1, 2, 3].map((d) => E({ date: C.addDays("2030-04-01", d) })), [K({})]), "2030-04", "2030-05-02").alertes, "supplémentaires"));
// déclaration faite trop tôt, puis travail ajouté
const s1 = S([E({ date: "2030-04-10" })], [K({ id: "x", du: "2030-04-10", au: "2030-04-10" }), K({ id: "y", du: "2030-04-29", au: "2030-04-30" })]);
s1.paie.declarations = { "2030-04": { date: "2030-04-28", lignes: P.bilan(s1, "2030-04", "2030-04-28").lignes } };
s1.entries.push(E({ date: "2030-04-29" }));
m = P.bilan(s1, "2030-04", "2030-05-20");
eq("travail oublié retrouvé", [m.ecarts.length, m.ecarts[0].type, m.ecarts[0].apres.h, m.phase], [1, "manquant", 10, "close"]);
s1.paie.contrats[0].reels = { "2030-04": { heures: 10, brut: 160, ifc: 13, cp: 14 } };
eq("bulletin différent de l'estimation", P.bilan(s1, "2030-04", "2030-05-20").ecarts.map((e) => e.type).sort(), ["manquant", "modifié"]);
const L = { key: "l:a|2030-04", du: "2030-04-01", au: "2030-04-01", h: 5, brut: 50 };
eq("contrat rattaché après coup : pas d'écart", P.comparer([L], [{ ...L, key: "k|2030-04" }]), []);
eq("ligne en trop", P.comparer([L], []).map((x) => x.type), ["en trop"]);
// ARE
eq("ARE", (({ jours, montant, avance }) => [jours, montant, avance])(P.are(2100, { aj: 57, jours: 30 })), [4, 228, 182.4]);
eq("ARE jamais négative", P.are(5000, { aj: 40 }).jours, 0);
eq("ARE plafonnée", (({ jours, plafonne }) => [jours, plafonne])(P.are(1000, { aj: 60, sjr: 50 })), [8, true]);
eq("ARE non réglée", P.are(1000, {}), null);
// affichage du reste de l'appli
const aj = S([E({ id: "z", date: "2030-04-10", km: 10, frais: 5 }), E({ id: "w", date: "2030-04-11", lieu: "Autre" })]);
const ca = P.ajuster(aj, C.calculer(aj, "2030-05-02"));
eq("montants de l'appli", [ca.res.z.montant, ca.res.z.declarer, ca.res.z.total, ca.res.w.montant, ca.res.w.declarer], [157.3, 144.3, 162.3, 242, 222]);
eq("sans profil : même total que l'onglet Paie", (() => { const x = { ...aj, paie: undefined }; return [P.ajuster(x, C.calculer(x)).res.z.montant, P.bilan(x, "2030-04", "2030-05-02").total.brut]; })(), [242, 484]);
// saisies, import, fusion
eq("bulletin valide", P.verifierReel(reel), []);
for (const [t, x] of [["vide", {}], ["indemnités trop fortes", { ...reel, ifc: 150, cp: 60 }], ["net > brut", { ...reel, netAvant: 300 }], ["0 h", { ...reel, heures: 0 }]]) vrai("bulletin refusé : " + t, P.verifierReel(x).length);
vrai("contrat à l'envers refusé", P.verifierContrat(K({ du: "2030-04-10", au: "2030-04-01" }), []).length);
const k1 = K({ id: "k1", numero: "77", reels: { "2030-04": reel } });
vrai("numéro en double refusé", P.verifierContrat({ ...k1, id: "autre" }, [k1]).length);
const fichier = { app: "suivi-remplacements-profil", profil, contrats: [{ ...k1, reels: {} }, K({ id: "k2" })], entries: [E({ id: "i1", date: "2030-04-10", contratId: "k2" })] };
eq("profil valide", P.validerProfil(fichier), null);
vrai("profil invalide refusé", P.validerProfil({ ...fichier, profil: { ...profil, versions: [{ du: "x" }] } }));
let im = P.importerProfil(S([], [k1]), fichier);
eq("import sans écraser", [im.info.contrats, im.info.contratsGardes, im.info.entries, !!im.state.paie.contrats[0].reels["2030-04"]], [1, 1, 1, true]);
im = P.importerProfil(im.state, fichier);
eq("deuxième import sans doublon", [im.state.paie.contrats.length, im.state.entries.length], [2, 1]);
eq("jour déjà saisi ignoré", P.importerProfil(S([E({ date: "2030-04-10" })]), fichier).info.ignorees, ["2030-04-10"]);
const fu = P.fusionner({ profil, contrats: [{ ...k1, reels: {} }] }, { contrats: [k1, K({ id: "k9" })], declarations: { "2030-03": { date: "2030-03-31", lignes: [] } } });
eq("fusion", [fu.contrats.length, !!fu.contrats[0].reels["2030-04"], Object.keys(fu.declarations)], [2, true, ["2030-03"]]);
vrai("sauvegarde abîmée refusée", P.validerPaie({ contrats: [{ id: "q" }] }));
eq("ancienne sauvegarde sans paie acceptée", P.validerPaie(undefined), null);

// ---- prêt à recopier ou non
const AU = "2030-05-02", etat = (st, mk, t) => { const x = P.bilan(st, mk || "2030-04", t || AU); return [x.etat, x.pret]; };
eq("mois complet : prêt", etat(S([E({ date: "2030-04-10" })], [K({})])), ["pret", true]);
eq("sans contrat : pas prêt", etat(S([E({ date: "2030-04-10" })])), ["incomplet", false]);
eq("sans taux (0 €) : pas prêt", etat({ ...S([E({ date: "2030-04-10", lieu: "Autre" })], [K({ lieu: "Autre" })]), settings: { ...C.DEFAULT_SETTINGS } }), ["incomplet", false]);
const mixte = { ...S([E({ date: "2030-04-10", lieu: "Autre", taux: 15 }), E({ date: "2030-04-11", lieu: "Autre" })], [K({ lieu: "Autre" })]), settings: { ...C.DEFAULT_SETTINGS } };
eq("une seule intervention sans taux : pas prêt", etat(mixte), ["incomplet", false]);
vrai("intervention sans taux signalée", al(P.bilan(mixte, "2030-04", AU).points, "sans taux"));
const trou = S([E({ date: "2030-04-10" }), E({ date: "2030-04-20" })], [K({})], { profil: { ...profil, versions: [V, { ...V, du: "2030-04-15", point: 0, smic: 0, revalo: 0 }] } });
vrai("barème vide pour une partie du mois", al(P.bilan(trou, "2030-04", AU).points, "Barème incomplet"));
eq("mois en cours : pas prêt", etat(S([E({ date: "2030-04-10" })], [K({})]), "2030-04", "2030-04-30"), ["encours", false]);
eq("mois vide : pas prêt", etat(S([])), ["vide", false]);
eq("prévu oublié : pas prêt", etat(S([E({ date: "2030-04-10", statut: "Prévu" })], [K({})])), ["incomplet", false]);
// ---- ARE
const A = { are: { aj: 50, sjr: 0, jours: 30 } }, areDe = (st, mk, t) => { const x = P.bilan(st, mk || "2030-04", t || AU); return [x.areEtat, x.are && x.are.montant]; };
eq("ARE d'un mois complet", areDe(S([E({ date: "2030-04-10" })], [K({})], A)), ["ok", 1400]);
eq("pas d'ARE : mois en cours", areDe(S([E({ date: "2030-04-10" })], [K({})], A), "2030-04", "2030-04-30"), ["encours", null]);
eq("pas d'ARE : mois futur", areDe(S([], [], A), "2031-03"), ["encours", null]);
eq("pas d'ARE : journée sans heures", areDe(S([E({ date: "2030-04-10", mode: "jour", heures: "", jours: 1 })], [K({})], A)), ["incomplet", null]);
eq("pas d'ARE : prévu oublié", areDe(S([E({ date: "2030-04-10", statut: "Prévu" })], [K({})], A)), ["incomplet", null]);
eq("pas d'ARE : mois vide non confirmé", areDe(S([], [], A)), ["vide", null]);
const D0 = { "2030-04": { date: "2030-05-01", lignes: [], maj: 1 } };
eq("ARE : mois sans travail confirmé", areDe(S([], [], { ...A, declarations: D0 })), ["ok", 1500]);
eq("pas d'ARE : travail déclaré mais absent de l'appli", areDe(S([], [], { ...A, declarations: { "2030-04": { date: "2030-05-01", lignes: [L], maj: 1 } } })), ["vide", null]);
eq("ARE mensuelle déjà enregistrée : refusée", areDe(S([E({ date: "2030-04-10" })], [K({})], { are: { aj: 1500, jours: 30 } })), ["invalide", null]);
eq("contrôle des montants ARE", [{ aj: 1500 }, { aj: 50, sjr: 2500 }, { aj: 90, sjr: 60 }, { aj: 50, sjr: 88 }, {}].map((x) => !!P.controleAre(x).erreur), [true, true, true, false, false]);
vrai("écart inhabituel signalé", P.controleAre({ aj: 20, sjr: 90 }).alerte);
// ---- mêmes chiffres dans tous les écrans
const tot = (st, pre) => { const k = P.ajuster(st, C.calculer(st, AU)); return { k, t: P.totaux(st, k, pre || "2030-04") }; };
const som = (k, f) => C.arrondi(Object.values(k.res).reduce((t, x) => t + (x[f] || 0), 0));
const mel = S([E({ id: "q1", date: "2030-04-10", heures: 7 }), E({ id: "q2", date: "2030-04-11", heures: 3.33 }), E({ id: "q3", date: "2030-04-12", heures: 5.1, frais: 4 })],
  [K({ id: "est" , du: "2030-04-09", au: "2030-04-20" }), K({ id: "bul", du: "2030-04-01", au: "2030-04-05", reels: { "2030-04": { ...reel, netPaye: "" } } })]);
let z = tot(mel), bz = P.bilan(mel, "2030-04", AU);
eq("Synthèse = Paie", [z.t.heures, z.t.brut, z.t.declarer], [bz.total.heures, bz.total.brut, bz.total.declarer]);
eq("somme du Journal = unité estimée, au centime", [som(z.k, "montant"), som(z.k, "declarer")], [bz.unites.find((u) => u.id === "est").brut, bz.unites.find((u) => u.id === "est").declarer]);
eq("frais à part du brut", [z.t.frais, z.t.total], [4, C.arrondi(z.t.brut + 4)]);
eq("année = somme des mois", tot(mel, "2030-").t.total, z.t.total);
eq("total par employeur", [z.t.employeurs.length, z.t.employeurs[0].total], [1, z.t.total]);
// bulletin : montants réels, répartis selon les heures saisies
const bu = S([E({ id: "b1", date: "2030-04-10", heures: 4 }), E({ id: "b2", date: "2030-04-11", heures: 8 })], [K({ reels: { "2030-04": reel } })]);
z = tot(bu);
eq("bulletin réparti", [som(z.k, "montant"), som(z.k, "declarer"), z.k.res.b1.source], [200, 185, "bulletin"]);
eq("bulletin payé : rien ne reste à payer", [z.t.paye, z.t.reste, z.k.res.b1.payeBulletin], [200, 0, true]);
bu.entries.pop(); z = tot(bu);
eq("saisies incomplètes : le total reste celui du bulletin", [z.t.heures, z.t.brut, z.k.res.b1.montant, z.t.provisoire], [12, 200, 66.67, true]);
// payé, en partie ou en totalité
const pa = S([E({ date: "2030-04-10", paye: true }), E({ date: "2030-04-11" })], [K({})]); z = tot(pa);
eq("une intervention payée sur deux", [z.t.brut, z.t.paye, z.t.reste], [314.6, 157.3, 157.3]);
pa.entries[1].paye = true; eq("tout payé", tot(pa).t.reste, 0);
// nuit de fin de mois : les deux mois ensemble donnent bien 8 h
const nu = S([E({ id: "nu", mode: "horaires", date: "2030-04-30", debut: "22:00", fin: "06:00" })], [K({ du: "2030-04-30", au: "2030-04-30" })]);
eq("nuit répartie sur deux mois", [tot(nu).t.heures, tot(nu, "2030-05").t.heures, som(tot(nu).k, "montant")], [2, 6, C.arrondi(tot(nu).t.brut + tot(nu, "2030-05").t.brut)]);
// heures déjà comprises dans deux bulletins
const co = S([E({ id: "co", date: "2030-04-08" })], [{ ...c1, reels: r12 }, { ...c2, reels: r12 }]); z = tot(co);
eq("heures déjà dans les bulletins", [z.k.res.co.montant, z.k.res.co.couvert, z.t.heures, z.t.provisoire], [0, true, 24, true]);
eq("prévu : estimé, mais pas compté", (() => { const q = tot(S([E({ id: "pv", date: "2030-04-10", statut: "Prévu" })], [K({})])); return [q.k.res.pv.montant, q.t.brut]; })(), [157.3, 0]);
eq("annulé : frais comptés", tot(S([E({ date: "2030-04-10", statut: "Annulé", frais: 6 })], [])).t.total, 6);
vrai("colonnes de l'export alignées", (() => { const l = C.csv(mel, tot(mel).k).split("\r\n"); return l.every((x) => x.split(";").length === l[0].split(";").length); })());
// ---- erreurs rattachées au bon champ
eq("erreurs du bulletin par champ", P.erreursReel({ heures: "", brut: NaN, ifc: 0, cp: 0 }).map((x) => x.k), ["heures", "brut"]);
eq("net trop élevé", P.erreursReel({ ...reel, netAvant: "", netPaye: 300 }).map((x) => x.k), ["netPaye"]);
eq("erreurs du contrat par champ", P.erreursContrat({ lieu: "", du: "2030-04-10", au: "2030-04-01" }, []).map((x) => x.k), ["lieu", "au"]);

// ======== version 2.2
// mois de paie d'un contrat long
const long = (dt, plus) => { const x = P.bilan(S([E({ date: dt })], [K({ id: "lg", du: "2030-04-01", au: "2030-05-31", ...plus })]), "2030-04", AU).unites[0]; return [x.paiement, x.paieAConfirmer]; };
eq("contrat long : d'après le jour travaillé, à confirmer", [long("2030-04-10"), long("2030-04-25")], [["2030-04", true], ["2030-05", true]]);
eq("mois de paie confirmé", long("2030-04-10", { paiements: { "2030-04": "2030-06" } }), ["2030-06", false]);
eq("contrat court : pas à confirmer", P.bilan(S([E({ date: "2030-04-10" })], [K({ du: "2030-04-10", au: "2030-04-10" })]), "2030-04", AU).unites[0].paieAConfirmer, false);
eq("paie signalée à confirmer", P.bilan(S([E({ date: "2030-04-10" })], [K({ du: "2030-04-01", au: "2030-05-31" })]), "2030-04", AU).paye.aConfirmer, true);
eq("contrat long sans date de clôture ou chez un autre employeur : aussi à confirmer", [P.bilan(S([E({ date: "2030-04-10" })], [K({ du: "2030-04-01", au: "" })], { profil: { ...S([]).paie.profil, cloture: 0 } }), "2030-04", AU).unites[0].paieAConfirmer,
  P.bilan(S([E({ date: "2030-04-10", lieu: "Ailleurs" })], [K({ lieu: "Ailleurs", du: "2030-04-01", au: "2030-06-30" })]), "2030-04", AU).unites[0].paieAConfirmer], [true, true]);
// jours d'ARE propres à chaque mois
const pj = { are: { aj: 50, jours: 30, parMois: { "2030-04": 15 } } };
eq("15 jours en avril seulement", [P.bilan(S([], [], pj), "2030-04", AU).areJours, P.bilan(S([], [], pj), "2030-03", AU).areJours], [15, 30]);
eq("0 jour indemnisable", P.are(0, { aj: 50, jours: 0 }).montant, 0);
// ARE selon la déclaration et après correction
const sd = S([E({ date: "2030-04-10" })], [K({ id: "sd" })], { ...A, declarations: { "2030-04": { date: "2030-05-01", maj: 1, lignes: [{ key: "sd|2030-04", du: "2030-04-01", au: "2030-04-30", h: 30, brut: 900 }] } } });
const bs = P.bilan(sd, "2030-04", AU);
eq("deux résultats d'ARE", [bs.areDeclaree.brut, bs.areDeclaree.montant, bs.are.montant], [900, 850, 1400]);
sd.paie.declarations["2030-04"].lignes = bs.lignes;
eq("un seul résultat sans écart", P.bilan(sd, "2030-04", AU).areDeclaree, null);
// limites
eq("valeurs refusées", [["v.2030-01-01.smic", 1231], ["profil.tauxNet", 7.7], ["profil.pas", 69], ["s.taux", 500], ["are.jours", 2.5], ["v.2030-01-01.base", 0], ["s.taux", NaN]].map(([c, v]) => !!P.controleValeur(c, v).erreur), Array(7).fill(true));
eq("valeurs à confirmer", [["v.2030-01-01.smic", 30], ["profil.tauxNet", 60], ["s.taux", 5]].map(([c, v]) => !!P.controleValeur(c, v).alerte), [true, true, true]);
eq("valeurs courantes et 0 acceptés", [["v.2030-01-01.smic", 12], ["profil.tauxNet", 77], ["s.taux", 0], ["profil.cloture", 23], ["inconnu", 5]].map(([c, v]) => { const x = P.controleValeur(c, v); return x.erreur || x.alerte; }), Array(5).fill(null));
eq("exemple de 10 h", [P.exemple(S([]), AU).brut, P.exemple({ settings: { taux: 20 } }, AU).brut], [157.3, 242]);
// profil créé depuis un bulletin : il doit redonner ce bulletin
const bul = { nom: "Nouvel employeur", du: "2030-04-02", au: "2030-04-12", heures: 37.5, brut: 803.4, ifc: 66.4, cp: 73.04, hDim: 5, eDim: 39.35, netAvant: 620, netPaye: 590 };
const pb = P.profilDepuisBulletin(bul);
const rejoue = P.bulletin(pb.profil, [{ date: "2030-04-02", h: 37.5, dim: 5, nuit: 0 }]);
eq("bulletin retrouvé au centime", [rejoue.brut, rejoue.ifc, rejoue.cp], [803.4, 66.4, 73.04]);
eq("taux retrouvés", [pb.profil.ifc, pb.profil.cp, pb.profil.tauxNet], [0.1, 0.1, 0.7717]);
eq("net retrouvé à 1 € près", Math.abs(P.net(pb.profil, 803.4).paye - 590) < 1, true);
eq("profil créé valide", P.validerPaie({ profil: pb.profil }), null);
eq("erreurs placées sur les champs", [{ ...bul, nom: "" }, { ...bul, au: "2030-03-01" }, { ...bul, eDim: "" }, { ...bul, hDim: 60 }, { ...bul, heures: 1, hDim: "", eDim: "" }, { ...bul, ifc: 300 }, { ...bul, netAvant: 100, netPaye: "" }, { ...bul, brut: "" }].map((x) => P.profilDepuisBulletin(x).erreurs[0].k), ["nom", "au", "eDim", "hDim", "heures", "ifc", "netAvant", "brut"]);
eq("bulletin sans net ni dimanche", (({ erreurs, netConnu, profil: q }) => [erreurs.length, netConnu, q.versions[0].dimEur, q.pas])(P.profilDepuisBulletin({ ...bul, hDim: "", eDim: "", netAvant: "", netPaye: "" })), [0, false, 0, 0]);
// liste « À faire »
const faire = (st, t) => P.aFaire(st, t).liste.map((x) => x.cle + (x.retard ? "!" : ""));
eq("appli vide : rien", faire({ entries: [] }, AU), []);
const uneEntree = { settings: { taux: 20 }, entries: [E({ date: "2030-04-10", lieu: "X" })] };
eq("rappel même sans profil", faire(uneEntree, AU).includes("actualisation|2030-04"), true);
eq("non inscrit : aucun rappel France Travail", faire({ ...uneEntree, prefs: { inscrit: false } }, AU), []);
eq("pas de rappel avant l'ouverture", faire({ ...uneEntree, entries: [E({ date: "2030-06-10", lieu: "X" })] }, "2030-06-20").some((x) => x.includes("2030-06")), false);
const sf = S([E({ date: "2030-01-10" })], [K({ id: "jf", du: "2030-01-10", au: "2030-01-10" })]);
eq("mois fermé jamais noté : déclaration et justificatif", faire(sf, "2030-02-20").filter((x) => x.includes("2030-01")).sort(), ["justificatif|2030-01", "nonnotee|2030-01"]);
sf.paie.declarations = { "2030-01": { date: "2030-02-01", lignes: P.bilan(sf, "2030-01", "2030-02-01").lignes, maj: 1 } };
eq("justificatif en retard toujours rappelé des mois après", faire(sf, "2030-08-20").includes("justificatif|2030-01!"), true);
eq("les retards passent en premier", faire(sf, "2030-08-20")[0], "justificatif|2030-01!");
sf.prefs = { ignores: { "justificatif|2030-01": true } };
eq("rappel masqué", [faire(sf, "2030-08-20").includes("justificatif|2030-01!"), P.aFaire(sf, "2030-08-20").masques], [false, 1]);
sf.entries.push(E({ date: "2030-01-12" }));
eq("écart ancien signalé", faire(sf, "2030-08-20").includes("ecart|2030-01"), true);
eq("sauvegarde rappelée dès le premier contrat", [faire({ entries: [], paie: { contrats: [K({})] }, prefs: { inscrit: false } }, AU), faire({ entries: [], lastBackup: "2030-05-01T10:00", paie: { contrats: [K({})] }, prefs: { inscrit: false } }, AU)], [["sauvegarde|"], []]);
// calendrier
const ics = P.agenda("2030-04-15");
eq("3 rappels, aux prochaines dates", (ics.match(/DTSTART:\d+T090000/g) || []), ["DTSTART:20300501T090000", "DTSTART:20300512T090000", "DTSTART:20300425T090000"]);
eq("calendrier bien formé", [ics.endsWith("END:VCALENDAR\r\n"), ics.split("\r\n").every((x) => Buffer.byteLength(x) <= 75), /[^\r]\n/.test(ics), (ics.match(/BEGIN:/g) || []).length === (ics.match(/END:/g) || []).length], [true, true, false, true]);
// sauvegardes
vrai("mois de paie invalide refusé", P.validerPaie({ contrats: [K({ paiements: { "2030-04": "bientôt" } })] }));
vrai("jours d'ARE invalides refusés", P.validerPaie({ are: { parMois: { "2030-04": 45 } } }));
eq("jours d'ARE fusionnés", P.fusionner({ are: { aj: 50, parMois: { "2030-04": 10 } } }, { are: { parMois: { "2030-03": 5, "2030-04": 20 } } }).are.parMois, { "2030-03": 5, "2030-04": 10 });

// ======== version 2.4 : SMIC légal et travail prévu
P.SMIC_LEGAL.push(...LEGAL);
const pl = { ...P.PROFIL, actif: true, nom: "Foyer", ifc: 0.1, cp: 0.1, versions: [{ ...P.VERSION, du: "2026-01-01", point: 4, coef: 300, base: 151.67, smic: 12, sujetion: 0 }] };
const h1 = (d) => P.bulletin(pl, [{ date: d, h: 10, dim: 0, nuit: 0 }]).smic;
eq("SMIC légal appliqué à partir du 1er décembre 2026 seulement", [h1("2026-11-30"), h1("2026-12-01")], [P.r2(120 - P.r2(300 * 4 / 151.67 * 10)), P.r2(125.1 - P.r2(300 * 4 / 151.67 * 10))]);
eq("barème plus haut que le SMIC légal : gardé", P.bulletin({ ...pl, versions: [{ ...pl.versions[0], smic: 13 }] }, [{ date: "2026-12-05", h: 10, dim: 0, nuit: 0 }]).smic, P.r2(130 - P.r2(300 * 4 / 151.67 * 10)));
eq("salaire par heure tiré d'un bulletin : pas de SMIC ajouté", P.bulletin({ ...pl, versions: [{ ...P.VERSION, du: "2026-01-01", horaire: 13 }] }, [{ date: "2026-12-05", h: 10, dim: 0, nuit: 0 }]).brut, P.r2(130 * 1.1 * 1.1 + 0.0001));
eq("un même bulletin à cheval sur la hausse", P.bulletin(pl, [{ date: "2026-11-30", h: 10, dim: 0, nuit: 0 }, { date: "2026-12-01", h: 10, dim: 0, nuit: 0 }]).smic, P.r2(h1("2026-11-30") + h1("2026-12-01")));
const sv24 = { settings: { taux: 0 }, entries: [], paie: { profil: pl, contrats: [K({ id: "kp", lieu: "Foyer", du: "2030-04-01", au: "2030-04-30" })] } };
sv24.entries = [E({ id: "a1", date: "2030-04-10", lieu: "Foyer", contratId: "kp" }), E({ id: "a2", date: "2030-04-20", lieu: "Foyer", contratId: "kp", statut: "Prévu" }), E({ id: "a3", date: "2030-04-21", lieu: "Foyer", contratId: "kp", statut: "Prévu", aConfirmer: true }), E({ id: "a4", date: "2030-04-22", lieu: "Foyer", contratId: "kp", statut: "Annulé" })];
const pv = P.prevision(sv24, "2030-04-15");
eq("prévision : fait + prévu, annulé exclu", pv.map((u) => [u.heures, u.heuresPrevues, u.incertaines, u.profil]), [[30, 20, 10, true]]);
eq("prévision : montant du mois complet", pv[0].brut, P.bulletin(pl, [{ date: "2030-04-10", h: 30, dim: 0, nuit: 0 }]).brut);
eq("la déclaration n'utilise jamais le prévu", P.bilan(sv24, "2030-04", "2030-05-02").total.heures, 10);
eq("aucun prévu : aucune prévision", P.prevision({ ...sv24, entries: sv24.entries.slice(0, 1) }, "2030-04-15"), []);
const tc = P.totalContrat(sv24, "kp", "2030-04-15");
eq("total du contrat", [tc.heures, tc.prevu, tc.incertain, tc.reel, tc.brut === pv[0].brut], [30, true, true, false, true]);
sv24.paie.contrats[0].reels = { "2030-04": { heures: 30, brut: 500, ifc: 40, cp: 44, netAvant: 380, netPaye: 360 } };
eq("bulletin reçu : il fait foi", (({ brut, reel }) => [brut, reel])(P.totalContrat(sv24, "kp", "2030-04-15")), [500, true]);

console.log(`${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
