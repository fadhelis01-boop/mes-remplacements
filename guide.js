/* Explications en langage simple. Chaque mot : titre, explication, exemple (ex) et endroit où le trouver (ou). */
(function (root) {
  "use strict";
  const MOTS = {
    brut: { t: "Brut", d: "Votre salaire avant les cotisations. Il est plus élevé que l'argent que vous recevez.", ou: "Sur le bulletin, à la ligne « Brut » ou « Total brut »." },
    net: { t: "Net", d: "L'argent qui vous revient. Le « net avant impôt » est calculé après les cotisations. Le « net payé » tient aussi compte de l'impôt prélevé : c'est la somme versée sur votre compte.", ou: "En bas du bulletin." },
    declarer: { t: "Montant à déclarer", d: "Le montant à recopier sur France Travail : le salaire brut, les primes et les congés payés, mais pas la prime de fin de contrat. Il correspond au mois où vous avez travaillé, même si vous êtes payé plus tard.", ex: "Total brut de 157,30 € − prime de fin de contrat de 13 € = 144,30 €. Sans les centimes, recopiez 144 €." },
    ifc: { t: "Prime de fin de contrat", d: "Elle est aussi appelée « indemnité de fin de contrat » ou « prime de précarité ». Elle est souvent de 10 % du salaire brut, mais elle n'est pas toujours due. Elle ne se déclare pas lors de l'actualisation.", ex: "Pour 130 € de salaire : 13 €.", ou: "Sur le bulletin, à la ligne « Indemnité de fin de contrat »." },
    cp: { t: "Congés payés", d: "Somme versée à la fin d'un CDD pour les congés que vous n'avez pas pris. Elle se déclare à France Travail.", ex: "10 % de 143 € (130 € de salaire + 13 € de prime de fin de contrat) = 14,30 €.", ou: "Sur le bulletin, à la ligne « Indemnité compensatrice de congés payés » ou « Congés payés CDD »." },
    actualisation: { t: "Actualisation", d: "Déclaration à faire chaque mois sur France Travail. Elle ouvre le 28 (le 26 en février) et ferme le 15 du mois suivant. Elle est obligatoire pour rester inscrit, même si vous n'avez pas travaillé. Une fois validée, elle ne peut plus être corrigée en ligne." },
    are: { t: "ARE", d: "L'allocation d'aide au retour à l'emploi est l'allocation chômage versée sous conditions. Quand vous travaillez, France Travail retire 70 % de votre salaire brut de votre allocation du mois, puis calcule le nombre de jours à payer. D'autres règles peuvent s'appliquer.", ex: "Avec 50 € par jour, un mois complet donne 1 500 €. Pour 1 000 € de salaire brut : 1 500 − 700 = 800 €, soit 16 jours à 50 €.", ou: "Sur votre notification de droits, cherchez « allocation journalière ». Ne prenez pas le montant du mois." },
    sjr: { t: "SJR", d: "Le salaire journalier de référence est calculé à partir de vos anciens salaires. Il sert à vérifier le plafond : votre ARE et votre salaire brut ne peuvent pas dépasser ensemble SJR × 30,42.", ex: "Avec un SJR de 80 €, le plafond est de 2 433,60 € pour le mois.", ou: "Sur votre notification de droits. C'est un montant par jour." },
    jours: { t: "Jours indemnisables", d: "Nombre de jours qui peuvent être payés dans le mois. Pour un mois complet, l'appli utilise 30 jours. Réduisez ce nombre, par exemple, en cas d'arrêt maladie, de délai avant le paiement ou de droits presque épuisés.", ou: "Sur votre relevé de situation ou auprès de votre conseiller." },
    avance: { t: "Avance", d: "Si votre salaire reste à justifier, France Travail peut d'abord verser 80 % de l'allocation calculée. Le reste est régularisé après réception des justificatifs. Si vous ne les envoyez pas à temps, l'avance peut être récupérée." },
    justificatif: { t: "Justificatif", d: "Le plus souvent, c'est votre bulletin de paie. S'il n'est pas transmis automatiquement, envoyez-le à France Travail avant la fin du mois qui suit le mois déclaré.", ex: "Pour un travail de novembre : avant le 31 décembre." },
    contrat: { t: "Contrat", d: "Chaque CDD peut correspondre à une ligne de votre déclaration. Ses dates servent à remplir cette ligne et à prévoir la paie. Pour deux CDD, créez deux contrats, même chez le même employeur.", ou: "Sur votre contrat de travail ou en haut du bulletin." },
    profil: { t: "Profil de paie", d: "Les règles qui permettent d'estimer vos prochains bulletins. Vous pouvez le créer en recopiant un bulletin ou importer un fichier. Il reste sur cet appareil." },
    cloture: { t: "Dernier jour payé le mois même", d: "Après cette date, le travail est payé le mois suivant. Demandez-la au service paie. Mettez 0 si tout est payé le mois même.", ex: "Avec 23, un contrat terminé le 25 novembre est payé en décembre." },
    pas: { t: "Taux d'impôt", d: "Pourcentage d'impôt prélevé sur votre salaire. Il peut changer plusieurs fois par an.", ou: "Sur le bulletin, à la ligne « Impôt prélevé à la source », ou sur impots.gouv.fr." },
    tauxnet: { t: "Net avant impôt ÷ brut", d: "Part du salaire brut qui reste après les cotisations. Elle sert à estimer le net.", ex: "770 € de net avant impôt ÷ 1 000 € de brut = 77 %." },
    imposable: { t: "Net imposable ÷ brut", d: "Part du salaire brut sur laquelle l'impôt est calculé. Elle est en général un peu plus élevée que le net avant impôt.", ou: "Sur le bulletin : net imposable ÷ total brut." },
    bareme: { t: "Barème", d: "Les tarifs utilisés à partir d'une date. Quand un tarif change, ajoutez un nouveau barème : les anciens mois ne changeront pas." },
    horaire: { t: "Salaire brut par heure", d: "Tout ce qui est payé pour une heure ordinaire, sans les majorations de dimanche, la prime de fin de contrat ni les congés payés. S'il est supérieur à 0, il remplace le point, le coefficient, la sujétion, le SMIC et la revalorisation." },
    point: { t: "Valeur du point et coefficient", d: "Certaines conventions collectives utilisent ces deux nombres pour calculer le salaire de base : coefficient × valeur du point.", ou: "En haut ou sur le côté du bulletin." },
    base: { t: "Heures par mois", d: "Durée mensuelle utilisée pour trouver le salaire d'une heure. Pour 35 h par semaine, c'est 151,67 h." },
    sujetion: { t: "Indemnité de sujétion", d: "Supplément prévu par certaines conventions collectives. Il est calculé en pourcentage du salaire de base.", ou: "Sur le bulletin, si votre employeur la verse." },
    smic: { t: "SMIC horaire", d: "Salaire brut minimum pour une heure. Si le salaire de base et l'indemnité de sujétion sont plus bas, l'appli ajoute la différence. Le SMIC change au moins une fois par an en général." },
    revalo: { t: "Revalorisation mensuelle", d: "Supplément brut prévu pour un mois complet. L'appli le calcule selon vos heures.", ex: "160 € pour 160 h = 1 € par heure." },
    dimanche: { t: "Dimanches et jours fériés", d: "Supplément pour chaque heure travaillée un dimanche ou un jour férié, en points ou en euros. L'appli ne l'ajoute qu'une fois si un jour est les deux à la fois. Vérifiez cette règle avec la paie." },
    nuit: { t: "Majoration de nuit", d: "Supplément en euros pour chaque heure de nuit. Laissez 0 si votre bulletin n'en contient pas, puis vérifiez avec la paie." },
    forfait: { t: "Forfait par jour", d: "Montant brut pour une journée entière, si vous n'êtes pas payé à l'heure. Sinon, laissez 0." },
    autres: { t: "Indemnités des autres employeurs", d: "Pourcentages ajoutés pour vos autres employeurs. Mettez 0 si l'indemnité n'est pas versée ou si elle est déjà comprise dans votre taux horaire." },
  };
  const LIENS = {
    ft: "https://www.francetravail.fr/accueil/",
    espace: "https://candidat.francetravail.fr/espacepersonnel/",
    cumul: "https://www.unedic.org/la-reglementation/fiches-thematiques/cumul-allocation-salaire",
  };
  const Guide = { MOTS, LIENS };
  if (typeof module !== "undefined" && module.exports) module.exports = Guide; else root.Guide = Guide;
})(typeof window !== "undefined" ? window : globalThis);
