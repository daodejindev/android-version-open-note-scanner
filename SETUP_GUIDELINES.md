## Guide d'installation et de développement

### 1. Installation des dépendances
Après avoir cloné le dépôt, installez les dépendances Node.js à la racine du projet :

```bash
npm install
```

### 2. Lancement en mode développement (Web / PWA)
```bash
npm run dev
```
L'interface est alors accessible localement sur `http://localhost:3000`.

### 3. Synchronisation et compilation Android (Gradle)
Le projet Gradle Android se trouve dans le dossier **`android/`** (et dépend de `node_modules/` généré par `npm install`).

1. Construire le bundle web et synchroniser vers Android :
   ```bash
   npm run cap:sync
   ```
2. Compiler l'APK Debug en une commande :
   ```bash
   npm run android:apk
   ```
   Ou ouvrir directement le sous-dossier **`android/`** dans Android Studio :
   ```bash
   npx cap open android
   ```
   *(Attention : n'ouvrez pas la racine du dépôt comme projet Gradle dans Android Studio ; sélectionnez toujours le sous-dossier `android/` qui contient `settings.gradle` et `build.gradle`.)*

### 4. Vérifications avant validation
```bash
npx tsc --noEmit
npm run lint
npm run build
```
