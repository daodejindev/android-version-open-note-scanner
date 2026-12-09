package com.todobom.opennotescanner;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private final Object exportLock = new Object();
    private String pendingCallbackId = null;
    private byte[] pendingExportBytes = null;
    private final Object captureLock = new Object();
    private String pendingCaptureCallbackId = null;

    private final ActivityResultLauncher<Intent> nativeCaptureLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                String callbackId;
                synchronized (captureLock) {
                    callbackId = pendingCaptureCallbackId;
                    pendingCaptureCallbackId = null;
                }
                if (callbackId == null) {
                    CapturedImageStore.clear();
                    return;
                }
                boolean ok = result.getResultCode() == Activity.RESULT_OK;
                if (!ok) {
                    CapturedImageStore.clear();
                }
                notifyNativeCaptureResult(callbackId, ok);
            }
        );

    private final ActivityResultLauncher<Intent> exportDocumentLauncher =
        registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                String callbackId;
                byte[] bytes;
                synchronized (exportLock) {
                    callbackId = pendingCallbackId;
                    bytes = pendingExportBytes;
                    pendingCallbackId = null;
                    pendingExportBytes = null;
                }

                if (callbackId == null) return;

                if (
                    result.getResultCode() == Activity.RESULT_OK &&
                    result.getData() != null &&
                    result.getData().getData() != null &&
                    bytes != null
                ) {
                    Uri destUri = result.getData().getData();
                    boolean written = writeBytesToUri(destUri, bytes);
                    notifyExportResult(callbackId, written, false);
                } else {
                    // User cancelled system document picker — nothing saved outside app folder
                    notifyExportResult(callbackId, false, true);
                }
            }
        );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge().getWebView();
        if (webView != null) {
            WebSettings settings = webView.getSettings();
            settings.setAllowFileAccessFromFileURLs(false);
            settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setGeolocationEnabled(false);
            settings.setSaveFormData(false);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                settings.setSafeBrowsingEnabled(false);
                webView.setImportantForAutofill(
                    View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
                );
            }

            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(false);
            cookieManager.setAcceptThirdPartyCookies(webView, false);
            webView.clearFormData();

            webView.addJavascriptInterface(
                new LocalAppVaultBridge(),
                "AndroidLocalSaver"
            );
        }
    }

    @Override
    public void onDestroy() {
        CapturedImageStore.clear();
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().clearFormData();
        }
        super.onDestroy();
    }

    private File getOrCreatePrivateAppFolder(String rawFolder) throws IOException {
        String safeFolder = sanitizeFolderName(rawFolder);
        File rootDir = getFilesDir().getCanonicalFile();
        File appDir = new File(rootDir, safeFolder).getCanonicalFile();
        if (!appDir.getPath().startsWith(rootDir.getPath() + File.separator)) {
            throw new SecurityException("Invalid private folder path");
        }
        if (!appDir.exists() && !appDir.mkdirs()) {
            throw new IOException("Unable to create private app directory");
        }
        File noMedia = new File(appDir, ".nomedia");
        if (!noMedia.exists()) {
            noMedia.createNewFile();
        }
        return appDir;
    }

    private File resolveConfinedFile(File appDir, String rawFileName) throws IOException {
        String safeName = sanitizeFileName(rawFileName);
        File baseDir = appDir.getCanonicalFile();
        File target = new File(baseDir, safeName).getCanonicalFile();
        if (!target.getPath().startsWith(baseDir.getPath() + File.separator)) {
            throw new SecurityException("Invalid file path outside private folder");
        }
        return target;
    }

    private boolean writeBytesToUri(Uri uri, byte[] bytes) {
        try (OutputStream out = getContentResolver().openOutputStream(uri)) {
            if (out == null) return false;
            out.write(bytes);
            out.flush();
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void notifyExportResult(
        String callbackId,
        boolean exported,
        boolean cancelled
    ) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String js =
            "window.__onAndroidExportResult && window.__onAndroidExportResult(" +
            JSONObject.quote(callbackId) +
            "," +
            exported +
            "," +
            cancelled +
            ")";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void notifyNativeCaptureResult(String callbackId, boolean ok) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String js =
            "window.__onAndroidNativeCapture && window.__onAndroidNativeCapture(" +
            JSONObject.quote(callbackId) +
            "," +
            ok +
            ")";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private static String sanitizeFileName(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "scan-" + System.currentTimeMillis() + ".bin";
        }
        String base = new File(name).getName();
        String cleaned = base.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..")) {
            return "scan-" + System.currentTimeMillis() + ".bin";
        }
        return cleaned;
    }

    private static String sanitizeFolderName(String folder) {
        if (folder == null || folder.trim().isEmpty()) {
            return "OpenNoteScanner";
        }
        String cleaned = folder.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..")) {
            return "OpenNoteScanner";
        }
        return cleaned;
    }

    private class LocalAppVaultBridge {

        @JavascriptInterface
        public boolean saveToAppFolder(
            String rawFolder,
            String rawFileName,
            String base64Data
        ) {
            try {
                File appDir = getOrCreatePrivateAppFolder(rawFolder);
                File outFile = resolveConfinedFile(appDir, rawFileName);
                byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean deleteFromAppFolder(String rawFolder, String rawFileName) {
            try {
                File appDir = getOrCreatePrivateAppFolder(rawFolder);
                File target = resolveConfinedFile(appDir, rawFileName);
                return !target.exists() || target.delete();
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean clearAppFolder(String rawFolder) {
            try {
                File appDir = getOrCreatePrivateAppFolder(rawFolder);
                File[] files = appDir.listFiles();
                if (files != null) {
                    for (File f : files) {
                        if (!".nomedia".equals(f.getName())) {
                            deleteRecursive(f);
                        }
                    }
                }
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean saveFile(
            String rawFileName,
            String mimeType,
            String base64Data
        ) {
            // Strictly private app internal folder (never MediaStore or device gallery)
            return saveToAppFolder("OpenNoteScanner", rawFileName, base64Data);
        }

        @JavascriptInterface
        public void exportFile(
            String callbackId,
            String rawFileName,
            String mimeType,
            String base64Data
        ) {
            final String safeName = sanitizeFileName(rawFileName);
            final String safeMime = (mimeType != null && !mimeType.isEmpty())
                ? mimeType
                : "application/octet-stream";
            final byte[] bytes;
            try {
                bytes = Base64.decode(base64Data, Base64.DEFAULT);
            } catch (Exception e) {
                notifyExportResult(callbackId, false, false);
                return;
            }

            synchronized (exportLock) {
                if (pendingCallbackId != null) {
                    notifyExportResult(callbackId, false, true);
                    return;
                }
                pendingCallbackId = callbackId;
                pendingExportBytes = bytes;
            }

            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(safeMime);
                intent.putExtra(Intent.EXTRA_TITLE, safeName);
                try {
                    exportDocumentLauncher.launch(intent);
                } catch (ActivityNotFoundException ex) {
                    synchronized (exportLock) {
                        pendingCallbackId = null;
                        pendingExportBytes = null;
                    }
                    // Fallback: write to private app Exports subfolder (no gallery/MediaStore)
                    boolean saved = saveToAppFolder(
                        "OpenNoteScanner_Exports",
                        safeName,
                        base64Data
                    );
                    notifyExportResult(callbackId, saved, false);
                }
            });
        }

        @JavascriptInterface
        public void captureHighResPhoto(String callbackId) {
            synchronized (captureLock) {
                if (pendingCaptureCallbackId != null) {
                    notifyNativeCaptureResult(callbackId, false);
                    return;
                }
                pendingCaptureCallbackId = callbackId;
            }
            CapturedImageStore.clear();
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(
                        MainActivity.this,
                        NativeCameraXActivity.class
                    );
                    nativeCaptureLauncher.launch(intent);
                } catch (Exception ex) {
                    synchronized (captureLock) {
                        pendingCaptureCallbackId = null;
                    }
                    CapturedImageStore.clear();
                    notifyNativeCaptureResult(callbackId, false);
                }
            });
        }

        @JavascriptInterface
        public String consumePendingCaptureDataUrl() {
            byte[] jpegBytes = CapturedImageStore.consume();
            if (jpegBytes == null || jpegBytes.length == 0) {
                return "";
            }
            return "data:image/jpeg;base64," + Base64.encodeToString(jpegBytes, Base64.NO_WRAP);
        }

        private void deleteRecursive(File target) {
            if (target.isDirectory()) {
                File[] children = target.listFiles();
                if (children != null) {
                    for (File child : children) {
                        deleteRecursive(child);
                    }
                }
            }
            target.delete();
        }
    }
}
