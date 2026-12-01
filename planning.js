/* Planning : « quand est-ce que je travaille la prochaine fois ? »
   Se fonde sur la date et l'heure, pas seulement sur le statut. L'heure est celle de l'appareil. */
(function (root) {
  "use strict";
  const node = typeof module !== "undefined" && module.exports;
  const C = node ? require("./core.js") : root.Core, Paie = node ? require("./paie.js") : root.Paie;
  // Instant réel d'une heure locale (minutes depuis minuit, au-delà de 1440 = lendemain), changements d'heure compris
  const instant = (date, min) => { const [y, m, d] = date.split("-").map(Number); return new Date(y, m - 1, d, 0, min).getTime(); };
  const horaire = (e) => { const p = C.plage(e); return p && !p.egal ? p : null; };

  // Statut proposé à la saisie : « Prévu » tant que le travail n'est pas terminé
  function statutAuto(e, date, now) {
    now = now || new Date();
    const t = C.todayIso(now);
    if (!C.isIso(date)) return "Effectué";
    if (date > t) return "Prévu";
    const p = horaire(e);
    return p && instant(date, p.fin) > now.getTime() ? "Prévu" : "Effectué";
  }

  function creneau(e, s, now, today) {
    const p = horaire(e), t = now.getTime();
    const x = { e, date: e.date, plage: p, deb: p ? instant(e.date, p.deb) : null, fin: p ? instant(e.date, p.fin) : null, duree: C.mesure(e, s).dur,
      incertain: !!e.aConfirmer && e.statut === "Prévu", notes: [] };
    // « Effectué » noté avant le début ne prouve pas que le travail est fini
    const faitLe = (debut) => e.statut === "Effectué" && (Number(e.updatedAt) || 0) >= debut;
    if (p) x.phase = t >= x.fin ? "fini" : t < x.deb ? "avenir" : faitLe(x.deb) ? "fini" : "encours";
    else x.phase = e.date < today ? "fini" : e.date > today ? "avenir" : faitLe(instant(e.date, 0)) ? "fini" : "jour"; // jour : aujourd'hui, heure inconnue
    x.tri = p ? x.deb : instant(e.date, 0);
    if (e.statut === "Effectué" && x.phase !== "fini") x.notes.push("Noté « Effectué » avant la fin. Vérifiez le statut.");
    return x;
  }

  function construire(state, now) {
    now = now || new Date();
    const today = C.todayIso(now), hier = C.addDays(today, -1), s = { ...C.DEFAULT_SETTINGS, ...(state.settings || {}) };
    const entries = (state.entries || []).filter((e) => C.isIso(e.date));
    const actifs = entries.filter((e) => e.statut !== "Annulé" && e.date >= hier).map((e) => creneau(e, s, now, today))
      .sort((a, b) => a.tri - b.tri || String(a.e.id).localeCompare(String(b.e.id)));

    // contrôles entre remplacements
    const note = (x, t) => { if (!x.notes.includes(t)) x.notes.push(t); };
    const poses = actifs.filter((x) => x.plage);
    for (let i = 0; i < poses.length; i++) for (let j = i + 1; j < poses.length && poses[j].deb < poses[i].fin; j++) {
      const a = poses[i], b = poses[j];
      if (a.phase === "fini" && b.phase === "fini") continue;
      for (const x of [a, b]) note(x, "Les horaires de deux remplacements se chevauchent.");
    }
    let avant = null; // fin la plus tardive parmi les remplacements des jours précédents
    for (let i = 0, k = 0; i < poses.length; i++) {
      for (; poses[k].date < poses[i].date; k++) avant = Math.max(avant || 0, poses[k].fin);
      const h = avant ? (poses[i].deb - avant) / 36e5 : 99;
      if (h >= 0 && h < 11) note(poses[i], `Seulement ${C.fmtH(h)} de repos avant ce remplacement (11 h en principe).`);
    }
    const parJour = {};
    for (const x of actifs) (parJour[x.date] = parJour[x.date] || []).push(x);
    for (const l of Object.values(parJour)) if (l.length > 1) for (const x of l) if (!x.plage) note(x, "Un autre remplacement est noté ce jour-là. Précisez les horaires.");
    for (const x of actifs) {
      if (C.isIndispo(state, x.date)) note(x, "Vous avez indiqué être indisponible ce jour-là.");
      else if (x.plage && x.plage.fin > 1440 && C.isIndispo(state, C.addDays(x.date, 1))) note(x, "Ce travail se termine un jour où vous êtes indisponible.");
    }

    // la réponse
    const reste = actifs.filter((x) => x.phase !== "fini");
    const enCours = reste.filter((x) => x.phase === "encours" && !x.incertain);
    const surs = reste.filter((x) => x.phase !== "encours" && !x.incertain);
    const prochain = surs[0] || null;
    const peutEtre = reste.filter((x) => x.incertain && (!prochain || x.tri < prochain.tri || (x.date === prochain.date && (!x.plage || !prochain.plage))));

    // prévus déjà terminés : on ne sait pas s'ils ont eu lieu
    const aValider = entries.filter((e) => e.statut === "Prévu" && e.date <= today).map((e) => creneau(e, s, now, today)).filter((x) => x.phase === "fini").sort((a, b) => a.tri - b.tri);

    // contrats en cours ou à venir sans aucun horaire noté : on travaille peut-être plus tôt
    const p = Paie.normaliser(state.paie);
    const sansHoraire = p.contrats.filter((c) => C.isIso(c.du) && (!c.au || c.au >= today)).filter((c) => {
      const de = c.du > today ? c.du : today, cle = Paie.employeur(p, c.lieu).cle;
      const dedans = entries.filter((e) => e.date >= c.du && (!c.au || e.date <= c.au)).filter((e) => {
        const f = Paie.contratDe(p, e);
        return f.contrat ? f.contrat.id === c.id : f.ambigu && Paie.employeur(p, e.lieu).cle === cle;
      });
      if (c.du === c.au && dedans.some((e) => e.statut === "Annulé")) return false;
      const vrais = dedans.filter((e) => e.statut !== "Annulé");
      return !vrais.some((e) => e.date >= de) && !(c.au === today && vrais.length); // dernier jour : le travail a pu se terminer ce matin
    }).sort((a, b) => a.du.localeCompare(b.du));
    const avantProchain = sansHoraire.filter((c) => !prochain || c.du <= prochain.date);

    // agenda jour par jour
    function jours(n) {
      const l = [];
      for (let k = 0; k < n; k++) {
        const date = C.addDays(today, k), ind = (state.indispo || []).find((x) => date >= x.du && date <= (x.au || x.du));
        l.push({ date, creneaux: parJour[date] || [], finNuit: (parJour[C.addDays(date, -1)] || []).filter((x) => x.plage && x.plage.fin > 1440 && x.phase !== "fini"),
          annules: entries.filter((e) => e.date === date && e.statut === "Annulé"), indispo: ind || null,
          contrat: sansHoraire.find((c) => date >= c.du && (!c.au || date <= c.au)) || null, type: C.typeJour(date, s) });
      }
      return l;
    }
    const apres = (date) => reste.filter((x) => x.date > date);
    return { now: now.getTime(), today, enCours, prochain, ensuite: surs[1] || null, peutEtre, aValider, sansHoraire, avantProchain, jours, apres, total: reste.length };
  }

  // « dans 25 min », « dans 2 h 10 », « dans 3 jours »
  function duree(ms) {
    const m = Math.max(1, Math.ceil(ms / 6e4));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${C.pad(m % 60)}` : ""}`;
  }
  function delai(x, now, today) {
    const n = C.dayNum(x.date) - C.dayNum(today);
    if (x.plage && x.deb - now < 24 * 36e5) return `dans ${duree(x.deb - now)}`;
    return n > 1 ? `dans ${n} jours` : "";
  }
  function quand(date, today) {
    const n = C.dayNum(date) - C.dayNum(today);
    return n === 0 ? "Aujourd'hui" : n === 1 ? "Demain" : n === 2 ? "Après-demain" : null;
  }
  // Entre minuit et 5 h, « demain » peut tromper : on précise de quelle nuit il s'agit
  function nuitDe(x) {
    if (!x.plage || x.plage.deb >= 300) return null;
    const j = (d) => C.JOURS[C.weekday(d) - 1].toLowerCase();
    return `dans la nuit de ${j(C.addDays(x.date, -1))} à ${j(x.date)}`;
  }

  const Planning = { instant, statutAuto, construire, duree, delai, quand, nuitDe };
  if (node) module.exports = Planning; else root.Planning = Planning;
})(typeof window !== "undefined" ? window : globalThis);
