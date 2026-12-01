// Tests du moteur de paie, avec des chiffres entièrement fictifs : node tests/paie.test.js
const C = require("../core.js"), P = require("../paie.js");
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
eq("montants de l'appli", [ca.res.z.montant, ca.res.z.total, ca.res.w.montant], [157.3, 162.3, 200]);
eq("sans profil : rien ne change", (() => { const x = { ...aj, paie: undefined }; return P.ajuster(x, C.calculer(x)).res.z.montant; })(), 200);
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

console.log(`${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
