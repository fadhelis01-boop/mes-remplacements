// Sauvegardes protégées, code d'ouverture et lexique : node tests/coffre.test.js
const K = require("../coffre.js"), G = require("../guide.js");
let ok = 0, ko = 0;
const eq = (n, g, x) => { if (JSON.stringify(g) === JSON.stringify(x)) ok++; else { ko++; console.log(`ÉCHEC ${n}\n  obtenu  : ${JSON.stringify(g)}\n  attendu : ${JSON.stringify(x)}`); } };
(async () => {
  const texte = JSON.stringify({ nom: "Éléonore", montant: "1 234,56 €", long: "x".repeat(60000) });
  const f = JSON.parse(JSON.stringify(await K.chiffrer(texte, "mot de passe été")));
  eq("bon mot de passe", (await K.dechiffrer(f, "mot de passe été")) === texte, true);
  eq("même mot de passe, accents écrits autrement", (await K.dechiffrer(f, "mot de passe e\u0301te\u0301")) === texte, true);
  eq("mauvais mot de passe", await K.dechiffrer(f, "Mot de passe été"), null);
  eq("rien de lisible dans le fichier", [JSON.stringify(f).includes("Éléonore"), JSON.stringify(f).includes("1 234")], [false, false]);
  eq("fichier modifié refusé", await K.dechiffrer({ ...f, donnees: (f.donnees[0] === "A" ? "B" : "A") + f.donnees.slice(1) }, "mot de passe été"), null);
  eq("fichier incomplet refusé", await K.dechiffrer({ ...f, iv: undefined }, "mot de passe été"), null);
  eq("réglage anormal refusé", await K.dechiffrer({ ...f, tours: 1e12 }, "mot de passe été"), null);
  const f2 = await K.chiffrer(texte, "mot de passe été");
  eq("deux sauvegardes toujours différentes", f.donnees === f2.donnees || f.sel === f2.sel || f.iv === f2.iv, false);
  eq("type de fichier reconnu", [K.estChiffre(f), K.estChiffre({ app: "suivi-remplacements" }), K.estChiffre(null)], [true, false, false]);
  const c = await K.creerCode("123456");
  eq("code", [await K.verifierCode("123456", c), await K.verifierCode("123457", c), await K.verifierCode("", c), await K.verifierCode("123456", {})], [true, false, false, false]);
  eq("code absent de ce qui est enregistré", JSON.stringify(c).includes("123456"), false);
  eq("attente après plusieurs erreurs", [0, 4, 5, 6, 20].map(K.attente), [0, 0, 30, 60, 900]);
  eq("chaque mot a un titre et une explication", Object.values(G.MOTS).every((m) => m.t && m.d.length > 20), true);
  eq("liens officiels en https", Object.values(G.LIENS).every((u) => /^https:\/\/([a-z]+\.)*(francetravail\.fr|unedic\.org)\//.test(u)), true);
  console.log(`${ok} réussis, ${ko} échoués`);
  process.exit(ko ? 1 : 0);
})();
