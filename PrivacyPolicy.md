Privacy Policy
==============

Open Scanner is an offline-first document scanner designed for strict confidentiality.

### Local-Only Processing
All image processing (automatic border detection, perspective correction, sharpening, filters, rotation, and PDF assembly) runs 100% locally on your device using embedded OpenCV (WebAssembly) and `pdf-lib`. No documents, images, text, or metadata are ever transmitted to external servers.

### No Network Access, Ads, or Telemetry
- **Android APK**: Compiled without `INTERNET` or `ACCESS_NETWORK_STATE` permissions (`tools:node="remove"`), with Android cloud backup (`allowBackup`), data extraction rules, WebView cookies, autofill, geolocation, and Safe Browsing disabled.
- **Web / PWA**: Enforces a strict Content Security Policy (`connect-src 'self'`, `object-src 'none'`) and contains zero analytics, advertising SDKs, or third-party cloud sync.

### Private App Storage
- Scanned documents are saved exclusively in the application's private internal storage (`getFilesDir()` with `.nomedia` on Android, local IndexedDB in browser) and are never added to the device's photo gallery or MediaStore.
- Uploaded images are re-encoded locally via HTML5 Canvas, stripping EXIF/GPS metadata.
- You can permanently delete individual documents or wipe all stored scans in one tap from the app folder or Settings.
