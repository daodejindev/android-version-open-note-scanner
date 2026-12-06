# Open Note Scanner (Hors ligne / Android APK & PWA)

Application de numérisation de documents sensibles (pièces d'identité, justificatifs, reçus, notes) fonctionnant **100 % hors ligne et en local**. Tous les traitements d'image, la détection des bords, le recadrage manuel et l'export PDF s'exécutent directement sur votre appareil, sans aucun envoi ni synchronisation vers Google ou des services tiers.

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
- **Aucun SDK Google / télémétrie** : aucune dépendance Google Play Services, GMS, Firebase, Analytics, Crashlytics, AdMob ou ML Kit ; le plugin `com.google.gms:google-services` a été retiré de `android/build.gradle` et `android/app/build.gradle`.

### 2. Durcissement du conteneur Capacitor et de la WebView (`capacitor.config.ts` & `MainActivity.java`)
- **Google Safe Browsing désactivé** (`setSafeBrowsingEnabled(false)` sous Android 8+) afin d'éviter toute requête externe de vérification d'URL.
- **Remplissage automatique et formulaires désactivés** (`IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS`, `setSaveFormData(false)`).
- **Cookies et géolocalisation désactivés** (`CookieManager.setAcceptCookie(false)`, `setAcceptThirdPartyCookies(..., false)`, `setGeolocationEnabled(false)`).
- **Accès fichiers croisés bloqué** (`setAllowFileAccessFromFileURLs(false)`, `setAllowUniversalAccessFromFileURLs(false)`).
- **Navigation externe et debug désactivés** (`allowNavigation: []`, `allowMixedContent: false`, `webContentsDebuggingEnabled: false`).
- **Dossier privé de l'application (`getFilesDir()` + `.nomedia`, zéro `MediaStore`)** : les documents scannés sont enregistrés exclusivement dans le dossier interne privé de l'application (`files/OpenNoteScanner`) muni d'un fichier `.nomedia`. Ils ne passent jamais par la galerie photo ni par le `MediaStore` de l'appareil, évitant toute indexation ou sauvegarde cloud automatique. L'export manuel passe par le sélecteur système Android (`ACTION_CREATE_DOCUMENT`) uniquement pour le ou les documents sélectionnés.

### 3. Politique réseau web / PWA (`index.html` & `vite.config.ts`)
- **Content Security Policy (CSP) stricte** : `connect-src 'self'`, `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` bloquent toute requête réseau sortante.
- **Zéro ressource distante** : aucune police Google Fonts, aucun CDN externe, aucun lien externe et aucune option de télémétrie ou de statistiques d'usage.
- **Mode hors ligne complet** : tous les assets, dont le moteur OpenCV WebAssembly, sont embarqués localement dans le bundle et mis en cache par le Service Worker (`vite-plugin-pwa` / Workbox).

### 4. Traitement OpenCV local, multi-pages et suppression
- **OpenCV embarqué sur l'appareil (`@techstark/opencv-js`)** : la détection de contours (Canny, `findContours`, `approxPolyDP`), le redressement de perspective (`getPerspectiveTransform` / `warpPerspective`), la rotation et le seuillage adaptatif (`adaptiveThreshold`) s'exécutent uniquement dans la mémoire locale, avec libération explicite des matrices (`Mat.delete()`).
- **Scans en couleurs et PDF par défaut** : la capture est réglée en couleurs et l'enregistrement s'effectue par défaut au format **PDF** local (le choix entre **PDF**, **JPEG** et **PNG** est disponible dans les **Paramètres**).
- **Numérisation multi-pages (Recto / Verso)** : le bouton **+ Page** permet d'enchaîner plusieurs pages (par ex. recto puis verso d'une pièce d'identité ou dossier multi-pages) avant d'assembler un unique PDF multi-pages sur l'appareil.
- **Recadrage manuel à 4 coins** : si la détection automatique échoue ou est imprécise, l'utilisateur peut ajuster manuellement les 4 coins avant d'enregistrer le scan.
- **Génération PDF locale (`pdf-lib`) & lecture QR locale (`jsqr`)** : assemblage de PDF mono ou multi-pages entièrement en mémoire sans partage vers des applications externes.
- **Stockage privé et effacement en un clic** : les documents sont conservés uniquement dans le dossier privé de l'application (`IndexedDB` + stockage interne Android `getFilesDir()`) et un bouton **Tout supprimer** (dans le dossier de l'app et dans les paramètres) efface définitivement tous les fichiers après utilisation.

---

## Commandes pour compiler l'APK Android

### Prérequis
- Node.js & npm
- Java JDK 17+ (testé avec OpenJDK 21)
- Android SDK (API 36 / Build Tools 35+) configuré (`ANDROID_HOME` ou `ANDROID_SDK_ROOT`)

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
Ou étape par étape :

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
En une seule commande multiplateforme (Windows / macOS / Linux) :
```bash
npm run android:release
```
Ou étape par étape sous **Windows (PowerShell)** :
```powershell
npm run cap:sync
cd android
.\gradlew.bat assembleRelease
cd ..
```
*(Note : sous Windows PowerShell 5.1, n'utilisez pas `&&` ; exécutez les commandes ligne par ligne ou avec `;`, et utilisez `.\gradlew.bat`.)*

L'APK générée se trouve à :
```text
android/app/build/outputs/apk/release/app-release-unsigned.apk
```

### 5. Installer l'APK sur un téléphone branché en USB (ADB)
```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

### 6. Vérifier les permissions et paramètres du manifeste dans l'APK compilée
**Windows (PowerShell) :**
```powershell
& "$env:ANDROID_HOME\build-tools\35.0.0\aapt2.exe" dump permissions android/app/build/outputs/apk/debug/app-debug.apk
```

**macOS / Linux :**
```bash
$ANDROID_HOME/build-tools/35.0.0/aapt2 dump permissions android/app/build/outputs/apk/debug/app-debug.apk
```
*(Résultat attendu : uniquement `android.permission.CAMERA`, aucune permission `INTERNET`.)*

---

## Développement et vérifications web

```bash
npm run dev     # Serveur de développement local (port 3000)
npm run build   # Build de production TypeScript + Vite + PWA
npm run lint    # Vérification ESLint
```

## Licence

Distribué sous licence GNU General Public License v3 (`GPLv3.TXT` / `LICENSE.txt`).
