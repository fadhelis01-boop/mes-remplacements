// Planning : node tests/planning.test.js (données fictives)
process.env.TZ = "Europe/Paris";
const P = require("../planning.js");
let ok = 0, ko = 0, n = 0;
const eq = (nom, g, x) => { if (JSON.stringify(g) === JSON.stringify(x)) ok++; else { ko++; console.log(`ÉCHEC ${nom}\n  obtenu  : ${JSON.stringify(g)}\n  attendu : ${JSON.stringify(x)}`); } };
const E = (date, debut, fin, plus) => ({ id: "e" + ++n, date, lieu: "Foyer", statut: "Prévu", mode: "horaires", debut, fin, pause: 0, ...plus });
const J = (date, plus) => ({ id: "j" + ++n, date, lieu: "Foyer", statut: "Prévu", mode: "jour", jours: 1, ...plus });
const K = (id, du, au, plus) => ({ id, lieu: "Foyer", numero: id, du, au, reels: {}, ...plus });
const T = (t) => new Date(t);
const bati = (entries, t, plus) => P.construire({ entries, ...plus }, T(t || "2030-04-10T12:00:00"));
const d = (x) => (x ? `${x.date} ${x.e.debut || "?"}` : null);

// 10 avril 2030 = mercredi
eq("rien de noté", (({ prochain, enCours, total }) => [prochain, enCours, total])(bati([])), [null, [], 0]);
eq("dans l'ordre du temps, pas de la saisie", (({ prochain, ensuite }) => [d(prochain), d(ensuite)])(bati([E("2030-04-20", "09:00", "17:00"), E("2030-04-12", "14:00", "18:00"), E("2030-04-12", "08:00", "12:00")])), ["2030-04-12 08:00", "2030-04-12 14:00"]);
eq("cet après-midi, même si noté « Effectué »", (({ prochain }) => [d(prochain), prochain.notes.length])(bati([E("2030-04-10", "14:00", "18:00", { statut: "Effectué" })])), ["2030-04-10 14:00", 1]);
eq("matin terminé : on passe au suivant", d(bati([E("2030-04-10", "08:00", "11:00"), E("2030-04-11", "09:00", "10:00")]).prochain), "2030-04-11 09:00");
eq("en cours, et le suivant reste affiché", (({ enCours, prochain }) => [enCours.map(d), d(prochain)])(bati([E("2030-04-10", "09:00", "17:00"), E("2030-04-11", "09:00", "10:00")])), [["2030-04-10 09:00"], "2030-04-11 09:00"]);
eq("à l'heure du début : en cours ; à l'heure de fin : terminé", ["2030-04-10T09:00:00", "2030-04-10T17:00:00"].map((t) => (({ enCours, aValider }) => [enCours.length, aValider.length])(bati([E("2030-04-10", "09:00", "17:00")], t))), [[1, 0], [0, 1]]);
eq("marqué « Effectué » avant la fin : terminé", bati([E("2030-04-10", "09:00", "17:00", { statut: "Effectué", updatedAt: T("2030-04-10T11:30:00").getTime() })]).enCours.length, 0);
eq("« Effectué » noté avant le début : encore en cours", (({ enCours }) => [enCours.length, enCours[0].notes.length])(bati([E("2030-04-10", "09:00", "17:00", { statut: "Effectué", updatedAt: T("2030-04-10T07:00:00").getTime() })])), [1, 1]);
eq("sans heure, « Effectué » noté la veille : reste affiché", bati([J("2030-04-10", { statut: "Effectué", updatedAt: T("2030-04-09T20:00:00").getTime() })]).prochain.phase, "jour");
eq("nuit commencée hier : encore en cours à 3 h", (({ enCours, prochain }) => [enCours.map(d), prochain])(bati([E("2030-04-09", "22:00", "06:00")], "2030-04-10T03:00:00")), [["2030-04-09 22:00"], null]);
eq("nuit terminée à 6 h", bati([E("2030-04-09", "22:00", "06:00")], "2030-04-10T06:00:00").aValider.length, 1);
eq("annulé : jamais proposé", bati([E("2030-04-11", "09:00", "17:00", { statut: "Annulé" })]).prochain, null);
eq("aujourd'hui sans heure : reste affiché", (({ prochain, aValider }) => [d(prochain), prochain.phase, aValider.length])(bati([J("2030-04-10"), E("2030-04-11", "09:00", "17:00")])), ["2030-04-10 ?", "jour", 0]);
eq("aujourd'hui sans heure, mais déjà fait", d(bati([J("2030-04-10", { statut: "Effectué", updatedAt: T("2030-04-10T11:00:00").getTime() }), E("2030-04-11", "09:00", "17:00")]).prochain), "2030-04-11 09:00");
eq("heure illisible : jour affiché sans heure", (({ prochain }) => [prochain.date, prochain.plage])(bati([E("2030-04-11", "", "17:00")])), ["2030-04-11", null]);
eq("date invalide ignorée", bati([E("", "09:00", "17:00")]).total, 0);
eq("changement d'année", d(bati([E("2031-01-02", "09:00", "17:00")], "2030-12-31T23:00:00").prochain), "2031-01-02 09:00");

// à confirmer
const inc = { aConfirmer: true };
eq("non confirmé : jamais présenté comme certain", (({ prochain, peutEtre }) => [d(prochain), peutEtre.map(d)])(bati([E("2030-04-11", "09:00", "17:00", inc), E("2030-04-12", "09:00", "17:00"), E("2030-04-13", "09:00", "17:00", inc)])), ["2030-04-12 09:00", ["2030-04-11 09:00"]]);
eq("seulement du non confirmé", (({ prochain, peutEtre }) => [prochain, peutEtre.length])(bati([E("2030-04-11", "09:00", "17:00", inc)])), [null, 1]);
eq("non confirmé sans heure, le même jour", bati([E("2030-04-11", "09:00", "17:00"), J("2030-04-11", inc)]).peutEtre.length, 1);
eq("non confirmé en cours : à part", (({ enCours, peutEtre }) => [enCours.length, peutEtre.length])(bati([E("2030-04-10", "09:00", "17:00", inc)])), [0, 1]);
eq("effectué : plus rien à confirmer", bati([E("2030-04-11", "09:00", "17:00", { ...inc, statut: "Effectué" })]).prochain.incertain, false);

// remplacements passés non mis à jour
eq("prévus passés, même anciens, du plus ancien au plus récent", bati([E("2030-04-08", "09:00", "17:00"), E("2029-12-01", "09:00", "17:00"), J("2030-04-09"), E("2030-04-08", "09:00", "10:00", { statut: "Effectué" })]).aValider.map((x) => x.date), ["2029-12-01", "2030-04-08", "2030-04-09"]);

// contrôles
const notes = (l, t, plus) => bati(l, t, plus).jours(10).flatMap((x) => x.creneaux).map((x) => x.notes.map((z) => z.slice(0, 12)));
eq("chevauchement signalé des deux côtés", notes([E("2030-04-11", "09:00", "17:00"), E("2030-04-11", "16:00", "20:00")]), [["Les horaires"], ["Les horaires"]]);
eq("chevauchement avec une nuit", notes([E("2030-04-11", "22:00", "07:00"), E("2030-04-12", "06:00", "10:00")]), [["Les horaires"], ["Les horaires"]]);
eq("horaires qui se suivent : pas de chevauchement", notes([E("2030-04-11", "09:00", "12:00"), E("2030-04-11", "12:00", "17:00")]), [[], []]);
eq("repos trop court", notes([E("2030-04-11", "14:00", "22:00"), E("2030-04-12", "08:00", "12:00")]), [[], ["Seulement 10"]]);
eq("11 h de repos : rien", notes([E("2030-04-11", "14:00", "21:00"), E("2030-04-12", "08:00", "12:00")]), [[], []]);
eq("deux horaires le même jour : pas d'alerte de repos entre eux", notes([E("2030-04-11", "08:00", "10:00"), E("2030-04-11", "18:00", "20:00")]), [[], []]);
eq("repos trop court pour les deux horaires du lendemain concernés", notes([E("2030-04-11", "20:00", "02:00"), E("2030-04-12", "09:00", "10:00"), E("2030-04-12", "12:00", "14:00")]), [[], ["Seulement 7 "], ["Seulement 10"]]);
eq("jour indisponible", notes([E("2030-04-12", "09:00", "17:00")], null, { indispo: [{ du: "2030-04-11", au: "2030-04-13" }] }), [["Vous avez in"]]);
eq("fin de nuit un jour indisponible", notes([E("2030-04-11", "22:00", "06:00")], null, { indispo: [{ du: "2030-04-12", au: "" }] }), [["Ce travail s"]]);
eq("sans heure à côté d'un autre", notes([J("2030-04-11"), E("2030-04-11", "09:00", "12:00")]), [["Un autre rem"], []]);

// contrats sans horaire
const ctr = (contrats, entries, t) => (({ sansHoraire, avantProchain }) => [sansHoraire.map((c) => c.id), avantProchain.map((c) => c.id)])(bati(entries || [], t, { paie: { contrats } }));
eq("contrat à venir sans horaire", ctr([K("a", "2030-04-12", "2030-04-14")]), [["a"], ["a"]]);
eq("contrat avec un horaire", ctr([K("a", "2030-04-12", "2030-04-14")], [E("2030-04-13", "09:00", "10:00")]), [[], []]);
eq("contrat sans horaire, avant ou après le prochain travail", ctr([K("a", "2030-04-11", "2030-04-11"), K("b", "2030-04-20", "2030-04-21")], [E("2030-04-15", "09:00", "10:00")]), [["a", "b"], ["a"]]);
eq("contrat terminé : rien", ctr([K("a", "2030-04-01", "2030-04-09")]), [[], []]);
eq("contrat sans fin : plus aucun horaire à venir", ctr([K("a", "2030-04-01", "")], [E("2030-04-05", "09:00", "10:00", { statut: "Effectué" })]), [["a"], ["a"]]);
eq("dernier jour du contrat, travail déjà noté la veille", ctr([K("a", "2030-04-09", "2030-04-10")], [E("2030-04-09", "22:00", "06:00", { statut: "Effectué" })]), [[], []]);
eq("contrat d'un jour annulé", ctr([K("a", "2030-04-12", "2030-04-12")], [E("2030-04-12", "09:00", "10:00", { statut: "Annulé" })]), [[], []]);
eq("horaire d'un autre employeur : le contrat reste à compléter", ctr([K("a", "2030-04-12", "2030-04-12")], [E("2030-04-12", "09:00", "10:00", { lieu: "Ailleurs" })]), [["a"], ["a"]]);

// agenda
const ag = bati([E("2030-04-10", "22:00", "06:00"), E("2030-04-12", "09:00", "10:00", { statut: "Annulé" })], null, { indispo: [{ du: "2030-04-13", au: "2030-04-14", motif: "Congés" }] }).jours(5);
eq("agenda : jours, fin de nuit, annulé, indisponible", ag.map((x) => [x.date.slice(8), x.creneaux.length, x.finNuit.length, x.annules.length, x.indispo ? x.indispo.motif : ""]), [["10", 1, 0, 0, ""], ["11", 0, 1, 0, ""], ["12", 0, 0, 1, ""], ["13", 0, 0, 0, "Congés"], ["14", 0, 0, 0, "Congés"]]);
eq("fin à minuit pile : le lendemain reste libre", bati([E("2030-04-11", "18:00", "00:00")]).jours(3)[2].finNuit.length, 0);
eq("remplacements plus lointains", bati([E("2030-08-01", "09:00", "10:00")]).apres("2030-05-08").length, 1);
eq("jours fériés", bati([]).jours(13)[12].type.nom, "Lundi de Pâques");

// textes
const x = (date, h) => bati([E(date, h, "23:59")]).prochain;
const de = (date, h) => P.delai(x(date, h), T("2030-04-10T12:00:00").getTime(), "2030-04-10");
eq("délais", [de("2030-04-10", "12:25"), de("2030-04-10", "14:10"), de("2030-04-11", "08:00"), de("2030-04-11", "13:00"), de("2030-04-13", "08:00")], ["dans 25 min", "dans 2 h 10", "dans 20 h", "", "dans 3 jours"]);
eq("jamais « dans 0 min »", P.duree(20000), "1 min");
eq("59 min 30 s donne 1 h", P.duree(59.5 * 6e4), "1 h");
eq("jours proches", ["2030-04-10", "2030-04-11", "2030-04-12", "2030-04-13"].map((z) => P.quand(z, "2030-04-10")), ["Aujourd'hui", "Demain", "Après-demain", null]);
eq("après minuit, la nuit est précisée", [P.nuitDe(x("2030-04-11", "00:30")), P.nuitDe(x("2030-04-11", "05:00"))], ["dans la nuit de mercredi à jeudi", null]);
eq("nuit du passage à l'heure d'été : 1 h de moins à attendre", P.delai(bati([E("2030-03-31", "08:00", "10:00")], "2030-03-30T20:00:00").prochain, T("2030-03-30T20:00:00").getTime(), "2030-03-30"), "dans 11 h");
eq("nuit du passage à l'heure d'hiver : 1 h de plus", P.delai(bati([E("2030-10-27", "08:00", "10:00")], "2030-10-26T20:00:00").prochain, T("2030-10-26T20:00:00").getTime(), "2030-10-26"), "dans 13 h");

// statut proposé
const sa = (date, deb, fin) => P.statutAuto({ mode: "horaires", debut: deb, fin }, date, T("2030-04-10T12:00:00"));
eq("statut proposé selon l'heure", [sa("2030-04-11", "09:00", "10:00"), sa("2030-04-10", "14:00", "18:00"), sa("2030-04-10", "09:00", "17:00"), sa("2030-04-10", "08:00", "11:00"), sa("2030-04-10", "", ""), sa("2030-04-09", "22:00", "06:00"), sa("", "", "")],
  ["Prévu", "Prévu", "Prévu", "Effectué", "Effectué", "Effectué", "Effectué"]);

// rapidité
const gros = []; for (let i = 0; i < 1500; i++) gros.push(E(`2030-${String(4 + (i % 8)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`, "09:00", "17:00"));
const t0 = Date.now(); bati(gros).jours(56); eq("1 500 remplacements en moins de 400 ms", Date.now() - t0 < 400, true);

console.log(`${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
