# Open Scanner (Hors ligne / Android APK & PWA)

Licence MIT — Application de numérisation de documents sensibles (pièces d'identité, justificatifs, reçus, notes) fonctionnant **100 % hors ligne et en local**. Tous les traitements d'image, la détection des bords, le recadrage manuel et l'export PDF s'exécutent directement sur votre appareil, sans aucun envoi ni synchronisation vers Google ou des services tiers.

---

## Confidentialité et sécurité mises en place

### 1. Permissions et manifeste Android (`android/app/src/main/AndroidManifest.xml`)
- **Aucune permission réseau** : `android.permission.INTERNET` et `android.permission.ACCESS_NETWORK_STATE` sont explicitement supprimées lors de la fusion du manifeste (`tools:node="remove"`). L'APK ne peut matériellement ouvrir aucune connexion réseau.
- **Permission minimale unique** : seule la permission `android.permission.CAMERA` est déclarée (avec `android:required="false"` pour rester compatible avec tous les appareils).
- **Aucune sauvegarde cloud ni transfert automatique** :
  - `android:allowBackup="false"`
  - `android:fullBackupContent="false"`
  - `android:dataExtractionRules="@xml/data_extraction_rules"` (exclut `root`, `file`, `database`, `sharedpref` et `external` de `cloud-backup` et `device-transfer` sur Android 12+).
- **Aucun trafic non chiffré** : `android:usesCleartextTraffic="false"`.
- **Aucun SDK Google / télémétrie** : aucune dépendance Google Play Services, GMS, Firebase, Analytics, Crashlytics, AdMob ou ML Kit.

### 2. Durcissement du conteneur Capacitor et de la WebView (`capacitor.config.ts` & `MainActivity.java`)
- **Google Safe Browsing désactivé** (`setSafeBrowsingEnabled(false)` sous Android 8+) afin d'éviter toute requête externe de vérification d'URL.
- **Remplissage automatique et formulaires désactivés** (`IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS`, `setSaveFormData(false)` et nettoyage via `clearFormData()`).
- **Cookies et géolocalisation désactivés** (`CookieManager.setAcceptCookie(false)`, `setAcceptThirdPartyCookies(..., false)`, `setGeolocationEnabled(false)`).
- **Accès fichiers croisés bloqué** (`setAllowFileAccessFromFileURLs(false)`, `setAllowUniversalAccessFromFileURLs(false)`).
- **Navigation externe et débogage désactivés** (`allowNavigation: []`, `allowMixedContent: false`, `webContentsDebuggingEnabled: false`).
- **Dossier local privé et sélectionnable (`getFilesDir()` + `.nomedia` + `DocumentsProvider` local)** : les documents scannés sont enregistrés exclusivement dans le dossier interne de l'application (`files/OpenNoteScanner`) muni d'un fichier `.nomedia`, avec confinement canonique des chemins. Ils ne passent jamais par la galerie photo ni par le `MediaStore` et sont exclus des sauvegardes cloud. Un `DocumentsProvider` strictement local (`FLAG_LOCAL_ONLY`, protégé par `MANAGE_DOCUMENTS`, en lecture seule) permet à l'utilisateur de sélectionner facilement ses scans depuis le sélecteur de fichiers Android lors d'envois dans des formulaires en ligne, tandis que la suppression dans l'app efface immédiatement les fichiers du dossier.
- **Extinction automatique de la caméra** : la caméra est coupée dès la phase de nommage/enregistrement et dès que l'application passe en arrière-plan ou que l'écran est verrouillé.

### 3. Politique réseau web / PWA (`index.html` & `vite.config.ts`)
- **Content Security Policy (CSP) stricte** : `connect-src 'self'`, `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` bloquent toute requête réseau sortante.
- **Zéro ressource distante** : aucune police Google Fonts, aucun CDN externe, aucun lien externe et aucune option de télémétrie ou de statistiques d'usage.
- **Mode hors ligne complet** : tous les assets, dont le moteur OpenCV WebAssembly, sont embarqués localement dans le bundle et mis en cache par le Service Worker (`vite-plugin-pwa` / Workbox).

### 4. Traitement OpenCV local, filtres fixes et gestion du bas éclairage
- **OpenCV embarqué sur l'appareil (`@techstark/opencv-js`)** : la détection de contours multi-passes (filtrage médian, Canny Otsu, seuillage adaptatif morphologique, analyse Lab et enveloppe convexe pour cartes d'identité à coins arrondis), le redressement de perspective (`getPerspectiveTransform` / `warpPerspective`), la rotation (`90°` / `180°`), la conversion N&B et les filtres locaux **Netteté** et **Éclairage +** s'exécutent uniquement dans la mémoire locale, avec libération explicite des matrices (`Mat.delete()`).
- **Aucun filtre automatique caché** : la détection des bords est activable/désactivable (`Bords auto / Bords off`, activée par défaut), tandis que les filtres **Netteté** et **Éclairage +** sont des **paramètres fixes** (activés ou désactivés manuellement, **désactivés par défaut**).
- **Caméra principale pleine résolution intégrée & capture auto au focus** : sur Android APK, **CameraX** (`CAPTURE_MODE_MAXIMIZE_QUALITY`, ratio 4:3, capteur arrière principal uniquement) est directement intégré sans bascule depuis un aperçu basse qualité ; sur Web/PWA, le capteur arrière principal est sélectionné directement à sa résolution maximale. La mise au point tactile place la zone de focus à l'écran et la capture pleine résolution se déclenche automatiquement dès que le focus et les bords sont nets, avec suppression EXIF/GPS en RAM.
- **Bas éclairage net et rapide** : la caméra privilégie une fréquence d'images fluide (`30 ips`) pour éviter les vitesses d'obturation lentes sources de flou, et le filtre local **Éclairage +** (gamma + CLAHE sur la luminance) améliore luminosité et contraste après capture.
- **Scans multi-pages et PDF par défaut** : la capture est réglée en couleurs et l'enregistrement s'effectue par défaut au format **PDF** local (`pdf-lib`, mono ou multi-pages via **+ Page**), sans bouton de téléchargement d'images parasite lorsque le format PDF est sélectionné.
- **Effacement synchronisé** : le bouton **Supprimer** ou **Tout supprimer** efface définitivement les documents de la base locale et du dossier local de la tablette.

---

## Commandes pour compiler l'APK Android (Gradle & Android Studio)

> **Important (Gradle)** : le projet Gradle Android se situe dans le sous-dossier **`android/`** (et non à la racine Node/Vite du dépôt) et dépend de `node_modules/@capacitor/android`. Exécutez toujours `npm install` puis `npm run cap:sync` avant de lancer Gradle ou d'ouvrir **`android/`** dans Android Studio.

### Prérequis
- Node.js & npm
- **Java JDK 21** (requis par Capacitor 9 et AGP 8.13+ ; la JVM intégrée **JetBrains Runtime 21 / `jbr-21`** d'Android Studio convient directement)
- Android SDK (API 36 / Build Tools 35+) configuré (`ANDROID_HOME` ou `ANDROID_SDK_ROOT`)

> **Erreur `Dependency requires at least JVM runtime version 17. This build uses a Java 11 JVM`** :
> - **Dans Android Studio** : ouvrez **Settings** (`Ctrl+Alt+S` / `Cmd+,`) → **Build, Execution, Deployment → Build Tools → Gradle**, puis réglez **Gradle JDK** sur **jbr-21** (JetBrains Runtime 21) ou un **JDK 21**, puis cliquez sur **Sync Project with Gradle Files**.
> - **Dans le terminal** : définissez `JAVA_HOME` vers un **JDK 21** (par exemple sur Windows PowerShell : `$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"`).

### 1. Installer les dépendances
```bash
npm install
```

### 2. Construire l'application web et synchroniser avec Android
```bash
npm run cap:sync
```
*(Équivaut à `npm run build && npx cap sync android` : compile TypeScript + Vite + OpenCV et copie `dist/` dans `android/app/src/main/assets/public`.)*

### 3. Compiler l'APK Android (Debug — prête à installer / tester)
En une seule commande multiplateforme (Windows / macOS / Linux) depuis la racine du projet :
```bash
npm run android:apk
```
Ou ouvrir le dossier **`android/`** dans Android Studio :
```bash
npx cap open android
```
Ou étape par étape dans le terminal :

**Windows (PowerShell) :**
```powershell
npm run build
npx cap sync android
cd android
.\gradlew.bat assembleDebug
cd ..
```

**macOS / Linux :**
```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```
L'APK générée se trouve à :
```text
android/app/build/outputs/apk/debug/app-debug.apk
```

### 4. Compiler une APK Release (à signer avant distribution)
```bash
npm run android:release
```
L'APK générée se trouve à :
```text
android/app/build/outputs/apk/release/app-release-unsigned.apk
```

### 5. Installer l'APK sur un téléphone branché en USB (ADB)
```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

---

## Développement et vérifications web

```bash
npm run dev     # Serveur de développement local (port 3000)
npm run build   # Build de production TypeScript + Vite + PWA
npm run lint    # Vérification ESLint
```

## Licence

Open Scanner — Application web et Android sous **Licence MIT** (historique amont GPLv3 conservé dans `LICENSE.txt`).
