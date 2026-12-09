# Foire aux questions (FAQ) — Open Scanner

### Qu'est-ce qu'Open Scanner ?
Open Scanner est une application libre (Licence MIT) permettant de numériser des documents sensibles (pièces d'identité, justificatifs, factures, reçus, notes manuscrites) en images ou en PDF multi-pages, **100 % localement et hors ligne**, sans connexion réseau ni services tiers.

---

### L'application nécessite-t-elle Internet ou « OpenCV Manager » ?
Non. L'ensemble du moteur **OpenCV (WebAssembly)** et du générateur **PDF (`pdf-lib`)** est directement embarqué dans l'application.
* Aucun téléchargement supplémentaire n'est requis.
* L'APK Android ne possède aucune permission réseau (`INTERNET` et `ACCESS_NETWORK_STATE` sont explicitement retirées).
* Tous les calculs (détection de contours, redressement, filtres, rotation, assemblage PDF) s'exécutent uniquement dans la mémoire de votre appareil.

---

### Comment numériser un document (mono-page ou recto-verso / multi-pages) ?
1. Placez votre document sur une surface contrastée, éloignez la tablette ou le téléphone d'environ **15 à 25 cm** et cadrez-le dans le viseur.
2. Appuyez sur le bouton de capture rouge (ou sur **Photo HD** sur Android pour ouvrir directement le module **CameraX 4:3** pleine résolution, ou sur **Importer** pour charger une photo existante). L'autofocus se déclenche avant la prise de vue et les dimensions réelles en pixels s'affichent au recadrage.
3. Vérifiez ou ajustez manuellement les 4 coins du cadre si besoin, et pivotez la page (**90°** ou **180°**) si elle est mal orientée.
4. Pour scanner plusieurs pages dans un même document (ex. recto-verso d'une carte d'identité), appuyez sur **+ Page**, puis capturez les pages suivantes.
5. Appuyez sur **Enregistrer** (la caméra s'éteint immédiatement), donnez un nom au fichier et validez.

---

### Pourquoi la détection des bords ne trouve-t-elle parfois pas mon document ?
* Vérifiez que le contraste entre le document et le support (table/bureau) est suffisant (ex. feuille blanche sur fond sombre).
* Vous pouvez activer ou désactiver la détection automatique à tout moment grâce au bouton **Bords auto / Bords off** (ou dans les **Paramètres**).
* Si les bords ne sont pas détectés, aucun filtre automatique n'est appliqué : ajustez simplement les 4 poignées de recadrage manuellement ou passez en mode **Entier**.

---

### Comment éviter les photos floues en faible luminosité (bas éclairage) ?
En basse lumière, augmenter le temps d'exposition (vitesse d'obturation lente) rend la capture lente et floue au moindre mouvement. Open Scanner procède autrement :
* La caméra privilégie une fréquence d'images rapide (**24 à 30 images/s**) afin de conserver une obturation courte et nette.
* Un bouton **Mise au point** (barre supérieure) et la **mise au point tactile** (touchez directement le document dans le viseur) permettent de refaire le point instantanément.
* Le filtre fixe **Éclairage +** (désactivé par défaut) éclaircit localement les zones sombres et renforce le contraste après la capture, sans ralentir l'obturateur.
* Vous pouvez également activer le **Flash** depuis la barre supérieure si votre appareil en dispose.

---

### Comment fonctionne le paramètre de netteté ?
Le filtre **Netteté** est un paramètre fixe (activé ou désactivé, **désactivé par défaut**). Il ne s'active jamais automatiquement. Vous pouvez l'activer ou le couper à volonté depuis la barre d'outils du scanner, dans l'éditeur de page (**Filtres**) ou dans les **Paramètres**.

---

### Où sont stockés mes documents numérisés ? Sont-ils visibles dans la galerie ?
Non, jamais.
* **Sur Android (APK)** : les fichiers sont isolés dans le dossier interne privé de l'application (`files/OpenNoteScanner`) muni d'un fichier `.nomedia`. Ils n'apparaissent ni dans la galerie photo, ni dans `MediaStore`, et sont exclus des sauvegardes cloud (`allowBackup="false"`).
* **Sur navigateur / PWA** : ils restent stockés localement dans l'IndexedDB du navigateur.
* Depuis le **Dossier** de l'application, vous pouvez consulter vos documents, exporter uniquement ceux que vous sélectionnez (au format **PDF** par défaut, ou **JPEG** / **PNG** si sélectionné dans les **Paramètres**), ou tout effacer définitivement en un clic via **Tout supprimer**.

---

### Comment compiler l'APK avec Android Studio ou Gradle ?
Le projet Gradle Android ne se trouve pas à la racine du dépôt, mais dans le sous-dossier **`android/`**.
1. Exécutez d'abord `npm install` puis `npm run cap:sync` à la racine du projet.
2. Vérifiez que **Gradle JDK** utilise bien **JDK 21** (ou **`jbr-21`** intégré à Android Studio). Si vous voyez l'erreur `Dependency requires at least JVM runtime version 17. This build uses a Java 11 JVM`, allez dans **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK** et sélectionnez **jbr-21 / JDK 21** (ou pointez `JAVA_HOME` vers un JDK 21 en ligne de commande).
3. Ouvrez ensuite le dossier **`android/`** dans Android Studio (ou lancez `npm run android:apk` depuis la racine, ou `./gradlew assembleDebug` depuis `android/`).
