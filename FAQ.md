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
1. Placez votre document (feuille A4, reçu ou **carte d'identité**) sur une surface contrastée, éloignez la tablette d'environ **15 à 25 cm** et cadrez-le dans le viseur. La caméra principale de meilleure qualité est utilisée directement par défaut.
2. **Touchez l'écran** si vous souhaitez placer manuellement la zone de mise au point (réticule). Dès que les bords sont stables et que le focus est net, la **capture automatique** déclenche la prise de vue pleine résolution (ou appuyez à tout moment sur le bouton de capture rouge).
3. Vérifiez ou ajustez manuellement les 4 coins du cadre si besoin, et pivotez la page (**90°** ou **180°**) si elle est mal orientée.
4. Pour scanner plusieurs pages dans un même document (ex. recto-verso d'une carte d'identité), appuyez sur **+ Page**, puis capturez les pages suivantes.
5. Appuyez sur **Enregistrer** (la caméra s'éteint immédiatement), donnez un nom au fichier et validez.

---

### Pourquoi la détection des bords ne trouve-t-elle parfois pas mon document ?
* Vérifiez que le contraste entre le document (ou la carte d'identité) et la table est suffisant. OpenCV effectue plusieurs passes locales (dont une passe spéciale pour les coins arrondis et surfaces texturées).
* Vous pouvez activer ou désactiver la détection automatique à tout moment grâce au bouton **Bords auto / Bords off** (ou dans les **Paramètres**).
* Si les bords ne sont pas détectés, aucun filtre automatique n'est appliqué : ajustez simplement les 4 poignées de recadrage manuellement ou passez en mode **Entier**.

---

### Comment éviter les photos floues en faible luminosité (bas éclairage) ?
En basse lumière, augmenter le temps d'exposition (vitesse d'obturation lente) rend la capture lente et floue au moindre mouvement. Open Scanner procède autrement :
* La caméra principale conserve une obturation rapide et attend la confirmation du focus net avant de capturer.
* Vous pouvez toucher directement le document à l'écran pour placer la **zone de focus** (ou utiliser le bouton **Mise au point** dans la barre supérieure).
* Le filtre fixe **Éclairage +** (désactivé par défaut) éclaircit localement les zones sombres et renforce le contraste après la capture, sans ralentir l'obturateur.
* Vous pouvez également activer le **Flash** depuis la barre supérieure si votre appareil en dispose.

---

### Comment fonctionne le paramètre de netteté ?
Le filtre **Netteté** est un paramètre fixe (activé ou désactivé, **désactivé par défaut**). Il ne s'active jamais automatiquement. Vous pouvez l'activer ou le couper à volonté depuis la barre d'outils du scanner, dans l'éditeur de page (**Filtres**) ou dans les **Paramètres**.

---

### Où sont stockés mes documents numérisés ? Comment les envoyer dans un formulaire en ligne ?
* **Sur Android (APK)** : les fichiers sont stockés exclusivement en local dans le dossier interne de l'application (`files/OpenNoteScanner`) muni d'un fichier `.nomedia`. Ils n'apparaissent **jamais** dans la galerie photo ni dans `MediaStore`, et sont exclus de toute sauvegarde cloud (`allowBackup="false"`).
* **Sélection facile dans les formulaires en ligne** : ce dossier local **Open Scanner** est exposé en lecture locale uniquement (`FLAG_LOCAL_ONLY` + permission système `MANAGE_DOCUMENTS`) au sélecteur de fichiers d'Android. Lorsque vous cliquez sur *Choisir un fichier* dans un formulaire web, sélectionnez simplement **Open Scanner** dans le menu latéral du sélecteur de fichiers.
* **Suppression synchronisée** : dès que vous supprimez un document depuis le **Dossier** de l'app (ou via **Tout supprimer**), les fichiers PDF/images correspondants sont immédiatement effacés du dossier local de la tablette.
* **Sur navigateur / PWA** : ils restent stockés localement dans l'IndexedDB du navigateur et peuvent être exportés localement depuis le **Dossier**.

---

### Comment compiler l'APK avec Android Studio ou Gradle ?
Le projet Gradle Android ne se trouve pas à la racine du dépôt, mais dans le sous-dossier **`android/`**.
1. Exécutez d'abord `npm install` puis `npm run cap:sync` à la racine du projet.
2. Vérifiez que **Gradle JDK** utilise bien **JDK 21** (ou **`jbr-21`** intégré à Android Studio). Si vous voyez l'erreur `Dependency requires at least JVM runtime version 17. This build uses a Java 11 JVM`, allez dans **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK** et sélectionnez **jbr-21 / JDK 21** (ou pointez `JAVA_HOME` vers un JDK 21 en ligne de commande).
3. Ouvrez ensuite le dossier **`android/`** dans Android Studio (ou lancez `npm run android:apk` depuis la racine, ou `./gradlew assembleDebug` depuis `android/`).
