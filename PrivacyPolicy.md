Politique de confidentialité
============================

**Open Scanner** est un scanner de documents conçu pour fonctionner **100 % hors ligne**, avec un niveau maximal de confidentialité.

### Traitement strictement local
L'ensemble des traitements d'image (détection des bords, redressement de perspective, filtres de netteté et d'éclairage, rotation et assemblage PDF) s'exécute exclusivement sur votre appareil grâce aux bibliothèques embarquées **OpenCV (WebAssembly)** et **`pdf-lib`**. Aucun document, image, texte ou métadonnée n'est jamais envoyé vers un serveur externe.

### Aucun accès réseau, aucune publicité, aucune télémétrie
* **APK Android** : compilée sans permissions réseau (`INTERNET` et `ACCESS_NETWORK_STATE` explicitement retirées). La sauvegarde cloud automatique (`allowBackup`), les règles d'extraction de données, les cookies WebView, le remplissage automatique, la géolocalisation et Safe Browsing sont désactivés.
* **Web / PWA** : applique une politique de sécurité stricte (`connect-src 'self'`, `object-src 'none'`) et n'intègre aucun outil d'analyse, aucune publicité ni aucune synchronisation cloud.
* **Caméra** : la caméra s'arrête automatiquement dès que l'écran de nommage s'affiche, dès la fin du scan, ou lorsque l'application passe en arrière-plan / écran verrouillé.

### Stockage privé isolé
* Les documents numérisés sont conservés uniquement dans le dossier interne privé de l'application (`getFilesDir()` avec fichier `.nomedia` sur Android, ou IndexedDB locale dans le navigateur) et ne sont jamais ajoutés à la galerie photo ni au `MediaStore`.
* Les photos importées sont ré-encodées localement via HTML5 Canvas, ce qui supprime automatiquement les métadonnées EXIF et de géolocalisation (GPS).
* Vous pouvez supprimer un document ou effacer l'intégralité du stockage local en un clic depuis le **Dossier** ou les **Paramètres**.
