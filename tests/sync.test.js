// Appli ouverte dans deux fenêtres : node tests/sync.test.js
const C = require("../core.js"), F = C.fusion3;
let ok = 0, ko = 0;
const eq = (n, g, x) => { if (JSON.stringify(g) === JSON.stringify(x)) ok++; else { ko++; console.log(`ÉCHEC ${n}\n  obtenu  : ${JSON.stringify(g)}\n  attendu : ${JSON.stringify(x)}`); } };
const e = (id, v, t) => ({ id, v, updatedAt: t || 1 }), ids = (s) => s.entries.map((x) => x.id).sort().join();
const B = () => ({ settings: { taux: 10, ik: 0 }, entries: [e("a", 1), e("b", 1)], lieux: [{ id: "l1", nom: "Un" }], indispo: [],
  paie: { contrats: [{ id: "k", numero: "1", reels: { "2030-04": { brut: 1 } } }], declarations: {}, profil: { pas: 0.1, versions: [{ du: "2030-01-01", point: 4 }] } } });
const avec = (f) => { const x = B(); f(x); return x; };

// le cas de l'audit : A ajoute une intervention, B change un réglage sans l'avoir vue
let r = F(B(), avec((x) => { x.settings.taux = 14; }), avec((x) => x.entries.push(e("c", 1))));
eq("ajout + réglage : rien n'est perdu", [ids(r), r.settings.taux], ["a,b,c", 14]);
r = F(B(), avec((x) => x.entries.push(e("m", 1))), avec((x) => x.entries.push(e("o", 1))));
eq("deux ajouts", ids(r), "a,b,m,o");
eq("suppression d'un côté", ids(F(B(), avec((x) => x.entries.shift()), B())), "b");
eq("suppression + ajout", ids(F(B(), avec((x) => x.entries.shift()), avec((x) => x.entries.push(e("c", 1))))), "b,c");
eq("supprimée d'un côté, modifiée de l'autre : gardée", [F(B(), avec((x) => x.entries.shift()), avec((x) => { x.entries[0] = e("a", 9, 5); })), F(B(), avec((x) => { x.entries[0] = e("a", 9, 5); }), avec((x) => x.entries.shift()))].map(ids), ["a,b", "a,b"]);
const cf = [];
r = F(B(), avec((x) => { x.entries[0] = e("a", "ancien", 5); }), avec((x) => { x.entries[0] = e("a", "récent", 9); }), cf);
eq("même intervention : la plus récente, sans mélange", [r.entries.find((x) => x.id === "a").v, cf], ["récent", ["entries:a"]]);
eq("réglages différents : les deux gardés", F(B(), avec((x) => { x.settings.taux = 1; }), avec((x) => { x.settings.ik = 2; })).settings, { taux: 1, ik: 2 });
r = F(B(), avec((x) => { x.paie.contrats[0].reels["2030-05"] = { brut: 5 }; }), avec((x) => { x.paie.contrats[0].numero = "2"; x.paie.contrats[0].reels["2030-06"] = { brut: 6 }; }));
eq("bulletins et contrat modifiés en même temps", [r.paie.contrats[0].numero, Object.keys(r.paie.contrats[0].reels).sort()], ["2", ["2030-04", "2030-05", "2030-06"]]);
r = F(B(), avec((x) => { x.paie.declarations["2030-04"] = { maj: 1 }; x.paie.profil.versions.push({ du: "2031-01-01" }); }), avec((x) => { x.paie.declarations["2030-05"] = { maj: 1 }; x.paie.profil.pas = 0.2; }));
eq("déclarations, barèmes et impôt", [Object.keys(r.paie.declarations).sort(), r.paie.profil.versions.length, r.paie.profil.pas], [["2030-04", "2030-05"], 2, 0.2]);
eq("lieu renommé + lieu ajouté", F(B(), avec((x) => { x.lieux[0].nom = "Deux"; }), avec((x) => x.lieux.push({ id: "l2", nom: "Trois" }))).lieux.map((x) => x.nom).sort(), ["Deux", "Trois"]);
eq("tout effacer d'un côté", ids(F(B(), B(), avec((x) => { x.entries = []; }))), "");
// ancienne version de l'appli encore ouverte : elle réécrit des données périmées
eq("sans base : rien n'est supprimé", ids(F(null, avec((x) => x.entries.push(e("c", 1))), avec((x) => { x.entries = [e("a", 1), e("z", 1)]; }))), "a,b,c,z");
eq("ordre des champs sans effet", F({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } }, { a: { x: 3, y: 2 } }), { a: { x: 3, y: 2 } });
// faut-il réenregistrer ?
eq("élément manquant détecté", [C.ilManque(avec((x) => x.entries.push(e("c", 1))), B()), C.ilManque(B(), avec((x) => x.entries.push(e("c", 1)))), C.ilManque(B(), B())], [true, false, false]);
eq("bulletin ou déclaration manquants", [C.ilManque(B(), avec((x) => { x.paie.contrats[0].reels = {}; })), C.ilManque(avec((x) => { x.paie.declarations.z = {}; }), B())], [true, true]);
// « Annuler » ne retire que l'action annulée : fusion(après, avant, maintenant)
const avant = B(), apres = avec((x) => x.entries.push(e("moi", 1)));
const maintenant = avec((x) => { x.entries.push(e("moi", 1), e("autre", 1)); x.settings.ik = 3; });
r = F(apres, avant, maintenant);
eq("annuler un ajout garde la saisie de l'autre fenêtre", [ids(r), r.settings.ik], ["a,autre,b", 3]);
r = F(avec((x) => x.entries.shift()), B(), avec((x) => { x.entries.shift(); x.entries.push(e("autre", 1)); }));
eq("annuler une suppression", ids(r), "a,autre,b");
eq("annuler une modification", F(avec((x) => { x.entries[0] = e("a", 9, 5); }), B(), avec((x) => { x.entries[0] = e("a", 9, 5); })).entries.find((x) => x.id === "a").v, 1);

// corbeille (version 2.2) : une suppression et une restauration faites dans deux fenêtres différentes
{
  const x = (cle, date) => ({ cle, type: "lieu", date, maj: date, lib: cle, objet: { id: cle, nom: cle } });
  const b0 = { corbeille: [x("a", 1), x("b", 2)] };
  const f = C.fusion3(b0, { corbeille: [x("b", 2)] }, { corbeille: [x("c", 3), x("a", 1), x("b", 2)] }, []);
  eq("corbeille : restauré ici, ajouté ailleurs", f.corbeille.map((z) => z.cle).sort(), ["b", "c"]);
  eq("corbeille : élément gardé entier", f.corbeille.find((z) => z.cle === "c").objet, { id: "c", nom: "c" });
  eq("corbeille : absente dans une ancienne version, rien à réparer", C.ilManque({ corbeille: [x("a", 1)] }, {}), false);
}

console.log(`${ok} réussis, ${ko} échoués`);
process.exit(ko ? 1 : 0);
