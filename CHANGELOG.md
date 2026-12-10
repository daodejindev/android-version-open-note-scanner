Journal des modifications (Changelog)
=====================================

Version 2.0.0 — Édition Confidentialité & Hors ligne (Fork récent)
-----------------------------------------------------------------

### Sécurité, confidentialité et architecture hors ligne
* **Traitement 100 % local et hors ligne** : portage vers une architecture PWA + Capacitor embarquant OpenCV WebAssembly (`@techstark/opencv-js`) et `pdf-lib` sans aucune dépendance réseau ni « OpenCV Manager ».
* **Suppression complète de la télémétrie et des SDK tiers** : retrait de Google Play Services, AdMob, Google Analytics/Piwik, achats intégrés et synchronisation cloud.
* **Permissions Android minimales** : retrait explicite des permissions `INTERNET` et `ACCESS_NETWORK_STATE` (`tools:node="remove"`), conservation uniquement de `CAMERA`.
* **Isolation des fichiers** : stockage dans le dossier interne privé (`getFilesDir()` + `.nomedia`) avec confinement canonique des chemins, exclusion complète des sauvegardes cloud (`allowBackup="false"`, `data_extraction_rules.xml`), sans écriture dans la galerie / `MediaStore`.
* **Durcissement WebView & CSP** : désactivation des cookies, géolocalisation, remplissage automatique, Safe Browsing, débogage WebView et application d'une Content Security Policy stricte (`connect-src 'self'`).
* **Suppression des métadonnées EXIF/GPS** : ré-encodage local via HTML5 Canvas des photos importées.
* **Extinction automatique de la caméra** : arrêt immédiat du flux vidéo lors du nommage/enregistrement et lorsque l'application passe en arrière-plan ou que l'écran est verrouillé.

### Fonctionnalités et ergonomie
* **Interface modernisée** : thème rouge carmin (`#C93B4B` / `#F46B7A`), icône de sécurité/confidentialité personnalisée (PWA & icônes adaptatives Android) et traduction complète en français.
* **Export PDF par défaut et multi-pages (recto-verso)** : bouton **+ Page** pour assembler plusieurs pages dans un même PDF local ; retrait du bouton parasite d'export d'images lorsque le format PDF est sélectionné.
* **Détection automatique des bords activable** : activée par défaut avec bouton dédié **Bords auto / Bords off** et recadrage manuel à 4 poignées.
* **Rotation des documents** : boutons **90°** et **180°** disponibles lors du recadrage, dans la visionneuse et dans l'éditeur de page.
* **Mise au point caméra améliorée** : autofocus continu ciblant le document, mise au point tactile dans le viseur avec réticule et bouton dédié dans la barre supérieure.
* **Gestion du bas éclairage sans flou d'obturateur** : contrainte de fréquence d'images rapide (24–30 ips) pour éviter les poses longues floues, combinée au filtre fixe **Éclairage +** (gamma + CLAHE local sur la luminance).
* **Paramètres de filtres fixes (aucun auto-filtre)** : suppression du filtre blanc anti-ombres (*Filtre actif* / seuillage adaptatif) et de toute netteté automatique ; conservation uniquement des paramètres fixes **Netteté** et **Éclairage +** (activés ou désactivés manuellement, désactivés par défaut, en complément du mode Couleur / N&B).
* **Caméra principale haute qualité unique par défaut** : intégration directe de **CameraX** (`CAPTURE_MODE_MAXIMIZE_QUALITY`, ratio 4:3, capteur arrière principal uniquement) derrière le viseur sur Android et sélection directe du capteur arrière principal sur Web/PWA — aucun basculement depuis un aperçu basse qualité et suppression du bouton **Photo HD**.
* **Capture automatique au focus & zone de focus tactile** : touchez n'importe où sur le viseur pour placer la zone de mise au point (AF/AE) avec réticule ; la capture pleine résolution se déclenche automatiquement dès que le document est stable et le focus verrouillé (désactivable via le bouton **Capture auto / Manuel**).
* **Détection des bords améliorée (cartes d'identité et documents)** : analyse OpenCV multi-passes (filtrage médian + Canny Otsu, seuillage adaptatif morphologique et canal chromatique Lab) avec approximation progressive sur l'enveloppe convexe pour les coins arrondis et suppression de la contrainte stricte de boîte centrale en mode libre.
* **Workflow épuré sans bouton Importer** : retrait du bouton **Importer** du scanner pour privilégier la capture directe locale.
* **Dossier local accessible aux formulaires en ligne (`DocumentsProvider`)** : le dossier local privé (`files/OpenNoteScanner` + `.nomedia`) est exposé en lecture locale uniquement (`FLAG_LOCAL_ONLY`, protégé par `MANAGE_DOCUMENTS`, hors galerie/MediaStore et exclu de toute sauvegarde cloud) dans le sélecteur de fichiers Android pour joindre facilement les scans aux formulaires web ; toute suppression dans l'app efface immédiatement les fichiers du dossier.
* **Correction des zones de cadrage** : réinitialisation complète des repères de cadrage lors de l'arrêt caméra, du nommage et après enregistrement d'un document.
* **Nettoyage du code** : suppression de la fonction obsolète Auto QR (`jsqr`) et des codes morts associés.
* **Licence & Contributeurs** : passage de l'application sous Licence MIT (avec conservation de l'historique GPLv3 d'origine dans `LICENSE.txt`) et ajout de `@daodejindev` aux contributeurs.

---

Historique amont (Open Note Scanner d'origine)
----------------------------------------------

* **1.0.35** : Sujet de scan personnalisé (`@thrillfall`), export PDF initial (`@miclill`), traductions turque, persane, indonésienne et espagnole.
* **1.0.33 – 1.0.34** : Support PNG, correction visionneuse Android 9, traductions chinoise simplifiée, basque, grecque, néerlandaise, japonaise, italienne, allemande.
* **1.0.29 – 1.0.32** : Corrections d'autofocus (`@mattkhaw`), améliorations françaises (`@guillaume-roche`), partage depuis la galerie (`@Reylak`), retrait du lien Play Store OpenCV Manager.
* **1.0.20 – 1.0.28** : Dossier de stockage personnalisable, étiquettes sur les images, rotation capteur 180°, mode couleur amélioré, traductions diverses.
* **1.0.0 – 1.0.19** : Versions initiales Android, détection de contours OpenCV, galerie à zoom, mode flash et passage sous licence GPLv3.
