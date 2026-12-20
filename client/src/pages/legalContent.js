// Contenu des documents juridiques. Chaque document = { title, intro, sections: [{ h, p: [], ul: [] }] }.
// Modifier ici suffit : les pages se mettent à jour. N'oubliez pas d'incrémenter TERMS_VERSION.
import { COMPANY as C, TERMS_DATE_LABEL } from "./legalConfig";

const updated = `Dernière mise à jour : ${TERMS_DATE_LABEL}.`;

export const LEGAL_DOCS = {
  // ═══════════════════════════════════════════════════════════
  terms: {
    title: "Conditions Générales d'Utilisation",
    intro: [
      `Les présentes Conditions Générales d'Utilisation (« CGU ») régissent l'accès et l'utilisation de l'application et des services ${C.brand} (la « Plateforme »). En créant un compte ou en utilisant la Plateforme, vous acceptez les CGU. ${updated}`,
    ],
    sections: [
      {
        h: "1. Éditeur de la Plateforme",
        p: [
          `${C.brand} est éditée par ${C.legalName}, ${C.legalForm}, RCCM ${C.rccm}, dont le siège est situé ${C.address}. Contact : ${C.email} — WhatsApp assistance : ${C.supportWhatsApp}.`,
        ],
      },
      {
        h: "2. Définitions",
        ul: [
          "« Client » : toute personne qui commande une livraison, une course ou un produit via la Plateforme.",
          "« Livreur » ou « Coursier » : toute personne qui réalise des livraisons ou des courses via la Plateforme, à titre indépendant.",
          "« Vendeur » : tout commerçant ou particulier qui propose des produits via la Plateforme.",
          "« Commande » ou « Course » : toute demande de livraison, de transport ou d'achat enregistrée sur la Plateforme.",
          "« Jetons » : unités prépayées éventuellement nécessaires à certains Livreurs pour accepter des missions, selon le barème affiché dans l'application.",
        ],
      },
      {
        h: "3. Rôle de Mambo",
        p: [
          `${C.brand} est une plateforme technique de mise en relation entre Clients, Vendeurs et Livreurs. ${C.brand} n'est pas transporteur et n'est pas le vendeur des produits proposés par les Vendeurs, sauf mention contraire expresse. Les Livreurs et les Vendeurs agissent en leur nom propre et sous leur responsabilité.`,
        ],
      },
      {
        h: "4. Accès, compte et sécurité",
        ul: [
          "Le service est réservé aux personnes majeures (18 ans révolus) ayant la capacité de contracter.",
          "Vous devez fournir des informations exactes, complètes et à jour, et utiliser un numéro WhatsApp réel dont vous avez l'usage.",
          "Pour sécuriser les comptes, Mambo peut vous demander de prouver que vous recevez des messages sur ce numéro (message WhatsApp de vérification et code de confirmation). Tant que cette vérification n'est pas faite, certaines fonctions peuvent être bloquées.",
          "Votre schéma de connexion est personnel et confidentiel. Ne le communiquez à personne. Toute action réalisée avec votre compte est réputée faite par vous.",
          "Un compte est personnel et ne peut être ni prêté, ni vendu, ni partagé. Un seul compte par personne et par rôle, sauf accord de Mambo.",
          "Prévenez immédiatement l'assistance en cas de perte, de vol ou d'utilisation frauduleuse de votre compte.",
          "Les données demandées à l'inscription (nom, numéro de téléphone, photo de profil, informations sur le véhicule, documents professionnels, etc.) le sont pour des raisons de sécurité des différents utilisateurs (Clients, Vendeurs, Livreurs et Coursiers). En cas de besoin (enquête, fraude, vol, agression, litige grave, danger pour une personne) et sur demande régulière, ou lorsque la loi l'exige, Mambo peut transmettre ces données aux autorités ivoiriennes compétentes (police, gendarmerie, autorités judiciaires). Voir la Politique de confidentialité, section 7.",
        ],
      },
      {
        h: "5. Commandes et courses",
        p: [
          "Le Client décrit sa demande (adresses, produit ou colis, véhicule souhaité). Le prix est affiché avant validation ; il peut, selon les cas, faire l'objet d'une proposition de prix ou d'une négociation avec le Livreur. La Commande est conclue lorsqu'un Livreur l'accepte ou que la Plateforme la confirme.",
          "La remise du colis peut être sécurisée par un code à 6 chiffres ou un QR code que le Client communique au Livreur uniquement au moment de la réception effective.",
          "Les délais affichés sont des estimations : ils dépendent notamment de la circulation, de la météo, de l'état du réseau mobile et de la disponibilité des Livreurs.",
        ],
      },
      {
        h: "6. Prix et paiement",
        ul: [
          "Les prix sont exprimés en francs CFA (FCFA).",
          "Le paiement s'effectue selon les moyens proposés dans l'application (par exemple Wave ou d'autres moyens de paiement mobile, y compris via un prestataire de paiement tiers). Mambo ne connaît ni ne conserve vos codes secrets de paiement mobile.",
          "Les opérateurs et prestataires de paiement peuvent appliquer leurs propres frais et conditions.",
          "Toute preuve de paiement (capture, reçu) falsifiée, détournée ou utilisée plusieurs fois entraîne la suspension du compte et peut donner lieu à des poursuites.",
        ],
      },
      {
        h: "7. Annulation, remboursement, réclamations",
        p: [
          "Les règles d'annulation, de remboursement et de réclamation figurent dans la page « Annulation et remboursement », qui fait partie des CGU.",
        ],
      },
      {
        h: "8. Comportements et contenus interdits",
        ul: [
          "Faire transporter ou vendre des produits illicites ou dangereux : stupéfiants, armes, explosifs, produits contrefaits ou volés, espèces protégées, produits dont la vente est réglementée sans autorisation.",
          "Usurper une identité, fournir de faux documents, créer de faux comptes ou plusieurs comptes pour contourner une sanction.",
          "Falsifier un reçu, une preuve de paiement ou une position GPS.",
          "Contourner la Plateforme pour éviter ses commissions ou ses règles lorsque la mise en relation a été faite par Mambo.",
          "Insulter, menacer, harceler ou discriminer un autre utilisateur ou l'équipe Mambo.",
          "Perturber le service : attaque informatique, extraction automatisée de données, recherche de failles sans autorisation écrite, ingénierie inverse.",
        ],
      },
      {
        h: "9. Contenus que vous transmettez",
        p: [
          "Vous restez titulaire des droits sur les photos et documents que vous envoyez (photo de profil, boutique, produits, pièces justificatives). Vous accordez à Mambo une licence non exclusive, limitée au fonctionnement et à la promotion de la Plateforme, pour les héberger et les afficher. Vous garantissez avoir le droit de les publier.",
        ],
      },
      {
        h: "10. Responsabilité",
        ul: [
          "Mambo met en œuvre des moyens raisonnables pour assurer le service, sans garantir une disponibilité ininterrompue (maintenance, incident, force majeure).",
          "Mambo n'est pas responsable des retards ou inexécutions causés par un événement hors de son contrôle, ni des produits illicites ou non conformes confiés par un Vendeur ou un Client.",
          "Chaque Livreur est responsable des dommages qu'il cause lors de l'exécution d'une mission, et doit disposer des autorisations et assurances requises pour son activité.",
          "Rien dans les CGU n'exclut ni ne limite une responsabilité qui ne peut l'être selon la loi, ni les droits que la loi reconnaît aux consommateurs.",
        ],
      },
      {
        h: "11. Suspension et fermeture du compte",
        p: [
          "Mambo peut suspendre ou fermer un compte, avec ou sans préavis en cas de fraude, de danger ou de manquement grave, notamment en cas de non-respect des CGU. Vous pouvez demander la fermeture de votre compte à tout moment auprès de l'assistance ; les obligations déjà nées (commandes en cours, sommes dues) subsistent.",
        ],
      },
      {
        h: "12. Propriété intellectuelle",
        p: [
          `La marque ${C.brand}, le logo, l'interface, les textes, les images et le code de la Plateforme sont protégés. Toute reproduction ou réutilisation sans autorisation écrite est interdite.`,
        ],
      },
      {
        h: "13. Données personnelles",
        p: [
          "Le traitement de vos données personnelles est décrit dans la Politique de confidentialité, qui fait partie des CGU.",
        ],
      },
      {
        h: "14. Modification des CGU",
        p: [
          "Mambo peut modifier les CGU pour tenir compte de l'évolution du service ou de la loi. La version applicable est celle publiée dans l'application, avec sa date. En cas de modification importante, il vous sera demandé de les accepter de nouveau pour continuer à utiliser la Plateforme.",
        ],
      },
      {
        h: "15. Droit applicable et litiges",
        p: [
          "Les CGU sont régies par le droit ivoirien. En cas de différend, les parties recherchent d'abord une solution amiable en contactant l'assistance. À défaut, les juridictions compétentes d'Abidjan sont seules compétentes, sans préjudice des règles impératives de compétence applicables aux consommateurs.",
        ],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════
  courier: {
    title: "Conditions applicables aux Livreurs et Coursiers",
    intro: [
      `Ces conditions complètent les CGU pour toute personne qui réalise des livraisons ou des courses via ${C.brand}. ${updated}`,
    ],
    sections: [
      {
        h: "1. Statut indépendant",
        p: [
          `Le Livreur exerce son activité de manière indépendante. Aucun contrat de travail, de mandat ni de société n'est créé avec ${C.brand}. Le Livreur choisit librement ses horaires et les missions qu'il accepte. Il est seul responsable de ses obligations fiscales et sociales, de son véhicule, de son carburant, de son entretien et de ses assurances.`,
        ],
      },
      {
        h: "2. Conditions d'accès",
        ul: [
          "Être majeur ; les informations de l'inscription (nom, numéro, véhicule, documents du véhicule et permis de conduire, qui servent à vous identifier) doivent être exactes et à jour.",
          "Coursiers : le Coursier se déplace uniquement à pied ou à bicyclette. À Abidjan, il effectue les courses en magasin et la remise ; en zone rurale, où les distances sont courtes, il effectue la course et la livraison.",
          "Disposer d'un véhicule (ou d'un mode de déplacement) en règle, des documents obligatoires (permis, carte grise, assurance) lorsque la loi l'exige pour ce mode de transport.",
          "Utiliser un numéro WhatsApp réel et passer la vérification de numéro demandée à la connexion.",
          "Mambo peut refuser ou retirer l'accès après examen des documents, d'avis des Clients ou d'incidents.",
        ],
      },
      {
        h: "3. Missions, jetons et commissions",
        p: [
          "Pour accepter une mission, le Livreur peut devoir disposer de jetons ou accepter une commission, selon le barème affiché dans l'application au moment de l'acceptation. Les jetons et soldes prépayés sont destinés à l'usage de la Plateforme ; leur éventuel remboursement est examiné par l'assistance dans les conditions indiquées dans l'application.",
          "Les montants des courses, les modalités de règlement entre Client, Vendeur et Livreur, ainsi que les frais et commissions applicables sont ceux affichés dans l'application avant acceptation.",
        ],
      },
      {
        h: "4. Obligations pendant une mission",
        ul: [
          "Respecter le code de la route et la sécurité des personnes ; ne jamais utiliser le téléphone de manière dangereuse en conduisant.",
          "Activer la géolocalisation pendant la mission afin de permettre le suivi par le Client.",
          "Prendre soin du colis, ne pas l'ouvrir, ne pas le faire transporter par un tiers, le remettre uniquement à son destinataire contre le code ou le QR code de remise.",
          "Refuser tout colis illicite ou dangereux et prévenir l'assistance.",
          "Se comporter avec courtoisie et respect.",
        ],
      },
      {
        h: "5. Interdictions",
        ul: [
          "Prêter, vendre ou partager son compte, ou faire effectuer ses missions par une autre personne.",
          "Falsifier sa position, une preuve de remise ou un reçu de paiement.",
          "Détourner le colis ou les sommes encaissées pour le compte d'autrui.",
          "Demander au Client ou au Vendeur un paiement hors Plateforme pour contourner les commissions.",
        ],
      },
      {
        h: "6. Sanctions",
        p: [
          "En cas de manquement, Mambo peut avertir, suspendre temporairement ou fermer le compte, et retenir les sommes nécessaires à la réparation d'un préjudice établi. Le Livreur peut présenter ses explications à l'assistance.",
        ],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════
  seller: {
    title: "Conditions applicables aux Vendeurs",
    intro: [
      `Ces conditions complètent les CGU pour tout commerçant ou particulier qui vend des produits via ${C.brand}. ${updated}`,
    ],
    sections: [
      {
        h: "1. Statut et informations",
        p: [
          "Le Vendeur agit en son nom propre et sous sa seule responsabilité. Il fournit des informations exactes (identité, activité, adresse, numéro de téléphone, moyen de paiement). Le Vendeur fournit une pièce d'identité (CNI ou passeport), obligatoire à Abidjan et facultative en zone rurale. Les Vendeurs professionnels fournissent leur RCCM et leurs justificatifs lorsque la Plateforme le demande ; le profil peut rester en attente de validation tant que ces documents n'ont pas été contrôlés.",
        ],
      },
      {
        h: "2. Produits",
        ul: [
          "Les produits proposés doivent être licites, conformes à la réglementation (sanitaire, étiquetage, propriété intellectuelle) et correspondre à leur description.",
          "Le prix affiché est le prix final en FCFA, toutes taxes comprises.",
          "Le Vendeur tient ses stocks à jour et retire ou met en pause les produits indisponibles.",
          "Sont interdits notamment les produits illicites, contrefaits, dangereux ou dont la vente est soumise à une autorisation que le Vendeur ne détient pas.",
        ],
      },
      {
        h: "3. Commandes et préparation",
        p: [
          "Le Vendeur confirme et prépare les Commandes dans un délai raisonnable, remet les produits au Livreur contre le code ou le QR code de remise, et signale tout problème à l'assistance.",
        ],
      },
      {
        h: "4. Paiement, commissions et QR de paiement",
        p: [
          "Le Vendeur indique un moyen de paiement valide (par exemple un QR code ou un numéro marchand). Il est responsable de l'exactitude de ces informations. Les commissions et frais applicables sont ceux affichés dans l'application. Toute tentative de fraude (faux paiement, double encaissement) entraîne la suspension.",
        ],
      },
      {
        h: "5. Garanties et retours",
        p: [
          "Le Vendeur reste tenu des garanties légales qui lui incombent envers le Client (conformité du produit, vices cachés). Les réclamations sont traitées selon la page « Annulation et remboursement ».",
        ],
      },
      {
        h: "6. Contenus de la boutique",
        p: [
          "Les photos, logos et descriptions doivent appartenir au Vendeur ou être utilisés avec autorisation. Mambo peut retirer un contenu manifestement illicite ou trompeur.",
        ],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════
  privacy: {
    title: "Politique de confidentialité",
    intro: [
      `${C.legalName} (« ${C.brand} », « nous ») est responsable du traitement de vos données personnelles collectées via la Plateforme. Cette politique explique quelles données nous collectons, pourquoi, avec qui nous les partageons, combien de temps nous les gardons et comment exercer vos droits, conformément à la loi ivoirienne n° 2013-450 du 19 juin 2013 relative à la protection des données à caractère personnel. ${updated}`,
    ],
    sections: [
      {
        h: "1. Données que nous collectons",
        ul: [
          "Identité et contact : nom, numéro de téléphone/WhatsApp, adresse e-mail (le cas échéant, identifiant technique associé à votre numéro), photo de profil.",
          "Pièces justificatives : pièce d'identité (CNI ou passeport) des Vendeurs, obligatoire à Abidjan et facultative en zone rurale ; documents professionnels du Vendeur (RCCM) ; documents du véhicule et permis de conduire des Livreurs ; photos de boutique, logo, QR code de paiement. Les Clients et les Coursiers ne fournissent pas de pièce d'identité : leur numéro est vérifié par WhatsApp.",
          "Localisation : position GPS pendant l'utilisation de l'application et pendant une course, adresses de départ et de destination.",
          "Commandes et courses : produits, prix, statut, historique, échanges avec l'assistance, évaluations.",
          "Paiement : montants, références de transaction, preuves de paiement envoyées, statut de paiement. Nous ne recevons pas vos codes secrets de paiement mobile.",
          "Vérification du numéro : message WhatsApp de vérification, identifiant WhatsApp associé à votre numéro, code de confirmation (conservé sous forme protégée).",
          "Données techniques : identifiant de compte, adresse IP, type d'appareil et de navigateur, jeton de notification, journaux de sécurité.",
        ],
      },
      {
        h: "2. Pourquoi nous les utilisons",
        ul: [
          "Créer et gérer votre compte, vous identifier et sécuriser l'accès (exécution du contrat).",
          "Mettre en relation Clients, Vendeurs et Livreurs, calculer les itinéraires et les prix, suivre les courses (exécution du contrat).",
          "Vérifier l'existence de votre numéro, prévenir la fraude et les abus, et assurer la sécurité de l'ensemble des utilisateurs (intérêt légitime de sécurité).",
          "Traiter les paiements, commissions et réclamations (exécution du contrat, obligations légales et comptables).",
          "Vous envoyer des notifications liées à vos commandes, via l'application ou WhatsApp (exécution du contrat).",
          "Améliorer et sécuriser le service, produire des statistiques (intérêt légitime).",
          "Respecter nos obligations légales et répondre aux demandes des autorités ivoiriennes compétentes (voir section 7).",
        ],
        p: ["La géolocalisation et les notifications reposent sur votre consentement, que vous pouvez retirer dans les réglages de votre appareil ; certaines fonctions ne seront alors plus disponibles."],
      },
      {
        h: "3. Qui reçoit vos données",
        p: ["Nous ne vendons pas vos données. Elles sont accessibles à notre équipe habilitée et à des prestataires qui nous aident à faire fonctionner le service :"],
        ul: [
          "Google Firebase : authentification et base de données.",
          "Cloudinary : hébergement des images et documents.",
          "Prestataire de paiement (GeniusPay) et opérateurs de paiement mobile (par exemple Wave) : traitement des paiements.",
          "WhatsApp (Meta) : envoi et réception des messages de vérification et de notification.",
          "Services de lecture automatique de documents (par exemple OCR.space) : lecture du RCCM et de la pièce d'identité des Vendeurs, le cas échéant.",
          "Services de cartographie et d'itinéraires (par exemple Mapbox, MapLibre, Google Maps).",
          "Hébergeur du serveur (Render).",
          "Selon la course : les autres utilisateurs concernés (par exemple le Livreur voit le nom, le numéro et l'adresse du Client pour livrer ; le Client voit le nom, la photo, le véhicule et la position du Livreur).",
          "Les autorités ivoiriennes compétentes, en cas de besoin et dans les conditions décrites en section 7.",
        ],
      },
      {
        h: "4. Transferts hors de Côte d'Ivoire",
        p: [
          "Certains prestataires cités ci-dessus sont situés hors de Côte d'Ivoire (notamment en Europe et aux États-Unis). Les transferts sont encadrés conformément à la réglementation applicable, par des engagements contractuels et des mesures de sécurité adaptées.",
        ],
      },
      {
        h: "5. Durées de conservation",
        ul: [
          "Données de compte : pendant la durée de vie du compte, puis pendant une durée limitée après sa fermeture pour gérer d'éventuels litiges.",
          "Documents justificatifs (RCCM, véhicule, permis) : le temps nécessaire à la vérification et à la sécurité du service, puis suppression ou archivage restreint.",
          "Données de transaction et pièces comptables : durée imposée par les obligations légales et comptables applicables.",
          "Données de localisation : conservées pour la durée des courses et de leur historique, puis supprimées ou anonymisées.",
          "Journaux de sécurité : durée limitée, proportionnée à la prévention de la fraude.",
        ],
      },
      {
        h: "6. Vos droits",
        p: [
          `Vous disposez d'un droit d'accès, de rectification, de suppression, d'opposition (notamment à la prospection) et, lorsque le traitement repose sur votre consentement, du droit de le retirer à tout moment. Pour les exercer, écrivez à ${C.dpoEmail} ou contactez l'assistance WhatsApp ${C.supportWhatsApp} en joignant une preuve de votre identité. Nous répondons dans un délai raisonnable.`,
          "Si vous estimez que vos droits ne sont pas respectés, vous pouvez saisir l'Autorité de Régulation des Télécommunications/TIC de Côte d'Ivoire (ARTCI), autorité chargée de la protection des données personnelles.",
        ],
      },
      {
        h: "7. Sécurité des utilisateurs et communication aux autorités",
        p: [
          "Les données que nous demandons (identité déclarée, numéro de téléphone, photo, informations sur le véhicule, historique des commandes et des courses, position pendant une course, journaux de sécurité) sont demandées pour des raisons de sécurité des différents utilisateurs de la Plateforme : prévenir la fraude, l'usurpation d'identité et les abus, et pouvoir retrouver un responsable en cas d'incident.",
          "En cas de besoin, notamment en cas de suspicion d'infraction, de fraude, de vol, d'agression, de menace pour la sécurité d'une personne ou sur réquisition ou demande régulière d'une autorité, Mambo peut communiquer les données strictement nécessaires aux autorités ivoiriennes compétentes (police, gendarmerie, autorités judiciaires ou administratives habilitées). Cette communication est limitée à ce qui est nécessaire et se fait dans le respect de la loi n° 2013-450.",
        ],
      },
      {
        h: "8. Sécurité",
        p: [
          "Nous mettons en œuvre des mesures techniques et organisationnelles : connexions chiffrées, contrôle des accès, vérification des schémas de connexion côté serveur avec limitation des tentatives, cloisonnement des données par règles d'accès. Aucun système n'est infaillible : protégez votre schéma et signalez tout incident à l'assistance.",
        ],
      },
      {
        h: "9. Mineurs",
        p: ["Le service est réservé aux personnes majeures. Nous ne collectons pas sciemment de données de mineurs."],
      },
      {
        h: "10. Stockage local et cookies",
        p: [
          "L'application utilise le stockage local de votre appareil ou navigateur pour maintenir votre session, mémoriser vos préférences (secteur, dernière position, brouillons d'inscription) et le bon fonctionnement du service.",
        ],
      },
      {
        h: "11. Modifications",
        p: ["Nous pouvons mettre à jour cette politique. La version en vigueur est celle publiée dans l'application, avec sa date."],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════
  refunds: {
    title: "Annulation et remboursement",
    intro: [`Cette page fait partie des CGU de ${C.brand}. ${updated}`],
    sections: [
      {
        h: "1. Annulation par le Client",
        ul: [
          "Avant qu'un Livreur n'accepte la course : annulation gratuite.",
          "Après l'acceptation ou la prise en charge : des frais d'annulation, selon le barème affiché dans l'application, peuvent s'appliquer pour dédommager le déplacement déjà effectué.",
          "Une fois le colis récupéré, la course ne peut plus être annulée, sauf accord de l'assistance.",
        ],
      },
      {
        h: "2. Annulation par le Livreur ou le Vendeur",
        p: [
          "Un Livreur ou un Vendeur qui annule après acceptation sans motif valable s'expose à des avertissements puis à une suspension. Le Client est alors remboursé de toute somme déjà payée pour la course ou le produit non fourni.",
        ],
      },
      {
        h: "3. Problème de livraison (colis non livré, endommagé, incomplet)",
        ul: [
          `Signalez le problème à l'assistance (${C.supportWhatsApp}) dans les 48 heures suivant la livraison prévue, avec le numéro de commande et, si possible, des photos.`,
          "Mambo examine la demande avec le Client, le Livreur et le Vendeur, et peut demander des preuves (photos, position, code de remise).",
          "Selon les conclusions, la réparation peut prendre la forme d'un remboursement total ou partiel, d'une nouvelle livraison ou d'un avoir.",
        ],
      },
      {
        h: "4. Problème sur le produit",
        p: [
          "Pour un produit non conforme ou défectueux, la réclamation est adressée à l'assistance dans le même délai ; le Vendeur reste responsable de la conformité du produit et des garanties légales. Le remboursement est opéré au profit du Client une fois la réclamation reconnue fondée.",
        ],
      },
      {
        h: "5. Modalités de remboursement",
        p: [
          "Les remboursements sont faits, dans la mesure du possible, par le moyen de paiement d'origine ou par un moyen convenu avec l'assistance, dans un délai raisonnable après validation, sous réserve des délais des opérateurs de paiement. Les frais prélevés par un opérateur ou prestataire de paiement ne sont pas toujours remboursables.",
        ],
      },
      {
        h: "6. Jetons et soldes prépayés",
        p: [
          "Les jetons et soldes prépayés des Livreurs servent à utiliser la Plateforme. Une demande de remboursement pour un achat de jetons erroné ou non crédité est examinée par l'assistance sur présentation de la preuve de paiement.",
        ],
      },
      {
        h: "7. Fraude",
        p: ["Toute réclamation frauduleuse (fausses preuves, faux colis) peut entraîner le refus du remboursement, la suspension du compte et des poursuites."],
      },
    ],
  },

  // ═══════════════════════════════════════════════════════════
  notice: {
    title: "Mentions légales",
    intro: [updated],
    sections: [
      {
        h: "Éditeur",
        ul: [
          `Raison sociale : ${C.legalName}`,
          `Forme juridique : ${C.legalForm}`,
          `Capital : ${C.capital}`,
          `RCCM : ${C.rccm}`,
          `Compte contribuable : ${C.taxId}`,
          `Siège : ${C.address}`,
          `Directeur de la publication : ${C.publicationDirector}`,
          `Contact : ${C.email} — WhatsApp : ${C.supportWhatsApp}`,
        ],
      },
      {
        h: "Hébergement et services techniques",
        ul: [
          "Serveur applicatif : Render.",
          "Base de données et authentification : Google Firebase (Google LLC).",
          "Images et documents : Cloudinary.",
        ],
      },
      {
        h: "Propriété intellectuelle",
        p: [`La marque ${C.brand}, le logo, les textes, images et le code de la Plateforme sont protégés. Toute reproduction sans autorisation écrite est interdite.`],
      },
      {
        h: "Données personnelles",
        p: ["Voir la Politique de confidentialité. Autorité compétente : ARTCI (Côte d'Ivoire)."],
      },
      {
        h: "Droit applicable",
        p: ["Droit ivoirien. Juridictions compétentes : tribunaux d'Abidjan, sous réserve des règles impératives applicables aux consommateurs."],
      },
    ],
  },
};

export const LEGAL_LINKS = [
  { key: "terms", path: "/cgu", label: "Conditions d'utilisation" },
  { key: "privacy", path: "/confidentialite", label: "Confidentialité" },
  { key: "refunds", path: "/annulation-remboursement", label: "Annulation et remboursement" },
  { key: "courier", path: "/conditions-livreur", label: "Conditions Livreurs" },
  { key: "seller", path: "/conditions-vendeur", label: "Conditions Vendeurs" },
  { key: "notice", path: "/mentions-legales", label: "Mentions légales" },
];
