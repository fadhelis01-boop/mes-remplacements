/* Sauvegardes protégées par mot de passe et code d'ouverture (Web Crypto, sans dépendance).
   Sauvegarde : PBKDF2-SHA256 puis AES-GCM 256 bits. Le mot de passe n'est jamais enregistré.
   Code d'ouverture : il cache l'écran, il ne chiffre pas les données de l'appareil. */
(function (root) {
  "use strict";
  const APP = "suivi-remplacements-chiffre", TOURS = 600000, TOURS_CODE = 200000;
  const crypto = root.crypto || (typeof globalThis !== "undefined" ? globalThis.crypto : null);
  const octets = (t) => new TextEncoder().encode(t);
  function versB64(buf) {
    const u = new Uint8Array(buf); let s = "";
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    return btoa(s);
  }
  const deB64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
  const disponible = () => !!(crypto && crypto.subtle);
  const importer = (secret, usage) => crypto.subtle.importKey("raw", octets(String(secret).normalize("NFC")), "PBKDF2", false, [usage]);
  async function cle(mdp, sel, tours, usage) {
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: sel, iterations: tours }, await importer(mdp, "deriveKey"), { name: "AES-GCM", length: 256 }, false, [usage]);
  }
  async function chiffrer(texte, mdp) {
    const sel = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const donnees = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cle(mdp, sel, TOURS, "encrypt"), octets(texte));
    return { app: APP, version: 1, tours: TOURS, sel: versB64(sel), iv: versB64(iv), donnees: versB64(donnees) };
  }
  const estChiffre = (o) => !!o && o.app === APP;
  // Renvoie le texte, ou null si le mot de passe est faux ou le fichier abîmé
  async function dechiffrer(o, mdp) {
    if (!estChiffre(o) || o.version !== 1 || !(o.tours >= 100000 && o.tours <= 5000000)) return null;
    try {
      const clair = await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64(o.iv) }, await cle(mdp, deB64(o.sel), o.tours, "decrypt"), deB64(o.donnees));
      return new TextDecoder().decode(clair);
    } catch (e) { return null; }
  }
  async function empreinte(code, sel, tours) {
    return versB64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sel, iterations: tours }, await importer(code, "deriveBits"), 256));
  }
  async function creerCode(code) {
    const sel = crypto.getRandomValues(new Uint8Array(16));
    return { sel: versB64(sel), tours: TOURS_CODE, empreinte: await empreinte(code, sel, TOURS_CODE) };
  }
  async function verifierCode(code, v) {
    try { return (await empreinte(code, deB64(v.sel), v.tours)) === v.empreinte; } catch (e) { return false; }
  }
  // Attente après 5 erreurs : 30 s, puis le double à chaque nouvelle erreur, jusqu'à 15 min
  const attente = (essais) => (essais < 5 ? 0 : Math.min(900, 30 * 2 ** (essais - 5)));

  const Coffre = { disponible, chiffrer, dechiffrer, estChiffre, creerCode, verifierCode, attente };
  if (typeof module !== "undefined" && module.exports) module.exports = Coffre; else root.Coffre = Coffre;
})(typeof window !== "undefined" ? window : globalThis);
