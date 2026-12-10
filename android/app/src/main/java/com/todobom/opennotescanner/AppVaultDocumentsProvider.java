package com.todobom.opennotescanner;

import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Point;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import android.webkit.MimeTypeMap;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Locale;

/**
 * Local-only DocumentsProvider exposing strictly the app's private vault folder
 * (getFilesDir()/<active_folder>) to Android's system file picker so users can
 * easily attach scans to online forms without writing to MediaStore/Gallery
 * and without enabling cloud backup or third-party background access.
 */
public class AppVaultDocumentsProvider extends DocumentsProvider {

    private static final String PREFS_NAME = "open_scanner_vault_prefs";
    private static final String KEY_ACTIVE_FOLDER = "active_folder";
    private static final String DEFAULT_FOLDER = "OpenNoteScanner";
    private static final String ROOT_ID = "open_scanner_vault";
    private static final String ROOT_DOC_ID = "vault_root";
    private static final String FILE_DOC_PREFIX = "file:";

    private static final String[] DEFAULT_ROOT_PROJECTION = new String[] {
        Root.COLUMN_ROOT_ID,
        Root.COLUMN_MIME_TYPES,
        Root.COLUMN_FLAGS,
        Root.COLUMN_ICON,
        Root.COLUMN_TITLE,
        Root.COLUMN_SUMMARY,
        Root.COLUMN_DOCUMENT_ID,
    };

    private static final String[] DEFAULT_DOCUMENT_PROJECTION = new String[] {
        Document.COLUMN_DOCUMENT_ID,
        Document.COLUMN_MIME_TYPE,
        Document.COLUMN_DISPLAY_NAME,
        Document.COLUMN_LAST_MODIFIED,
        Document.COLUMN_FLAGS,
        Document.COLUMN_SIZE,
    };

    static String sanitizeFolderName(String folder) {
        if (folder == null || folder.trim().isEmpty()) {
            return DEFAULT_FOLDER;
        }
        String cleaned = folder.trim().replaceAll("[^a-zA-Z0-9._-]", "_");
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..")) {
            return DEFAULT_FOLDER;
        }
        return cleaned;
    }

    static String sanitizeFileName(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "";
        }
        String base = new File(name).getName();
        String cleaned = base.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (cleaned.isEmpty() || cleaned.equals(".") || cleaned.equals("..") || cleaned.equals(".nomedia")) {
            return "";
        }
        return cleaned;
    }

    static void setActiveFolder(Context context, String rawFolder) {
        if (context == null) return;
        String safe = sanitizeFolderName(rawFolder);
        SharedPreferences prefs = context
            .getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        if (!safe.equals(prefs.getString(KEY_ACTIVE_FOLDER, DEFAULT_FOLDER))) {
            prefs.edit().putString(KEY_ACTIVE_FOLDER, safe).apply();
        }
    }

    static String getActiveFolder(Context context) {
        if (context == null) return DEFAULT_FOLDER;
        SharedPreferences prefs = context
            .getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return sanitizeFolderName(prefs.getString(KEY_ACTIVE_FOLDER, DEFAULT_FOLDER));
    }

    static String getAuthority(Context context) {
        return context.getPackageName() + ".documents";
    }

    static void notifyVaultChanged(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        String authority = getAuthority(appCtx);
        try {
            Uri childrenUri = DocumentsContract.buildChildDocumentsUri(authority, ROOT_DOC_ID);
            appCtx.getContentResolver().notifyChange(childrenUri, null);
            Uri rootsUri = DocumentsContract.buildRootsUri(authority);
            appCtx.getContentResolver().notifyChange(rootsUri, null);
        } catch (Exception ignored) {
            // Best-effort picker refresh notification
        }
    }

    private File getVaultRootDir() throws IOException {
        Context ctx = getContext();
        if (ctx == null) {
            throw new IOException("Context unavailable");
        }
        File filesRoot = ctx.getFilesDir().getCanonicalFile();
        String folder = getActiveFolder(ctx);
        File vaultDir = new File(filesRoot, folder).getCanonicalFile();
        if (!vaultDir.getPath().startsWith(filesRoot.getPath() + File.separator)) {
            throw new SecurityException("Invalid vault directory");
        }
        if (!vaultDir.exists()) {
            vaultDir.mkdirs();
        }
        File noMedia = new File(vaultDir, ".nomedia");
        if (!noMedia.exists()) {
            try {
                noMedia.createNewFile();
            } catch (IOException ignored) {
                // Non-fatal
            }
        }
        return vaultDir;
    }

    private File getFileForDocumentId(String docId) throws FileNotFoundException {
        try {
            File vaultDir = getVaultRootDir();
            if (ROOT_DOC_ID.equals(docId)) {
                return vaultDir;
            }
            if (docId == null || !docId.startsWith(FILE_DOC_PREFIX)) {
                throw new FileNotFoundException("Unknown documentId");
            }
            String rawName = docId.substring(FILE_DOC_PREFIX.length());
            String safeName = sanitizeFileName(rawName);
            if (safeName.isEmpty() || !safeName.equals(rawName)) {
                throw new SecurityException("Invalid document name");
            }
            File target = new File(vaultDir, safeName).getCanonicalFile();
            if (!target.getPath().startsWith(vaultDir.getPath() + File.separator)) {
                throw new SecurityException("Path traversal blocked");
            }
            if (!target.exists() || !target.isFile()) {
                throw new FileNotFoundException("Document does not exist");
            }
            return target;
        } catch (IOException e) {
            throw new FileNotFoundException("Unable to resolve vault file");
        }
    }

    private String getDocIdForFile(File file, File vaultDir) throws IOException {
        File canonical = file.getCanonicalFile();
        if (canonical.equals(vaultDir)) {
            return ROOT_DOC_ID;
        }
        return FILE_DOC_PREFIX + canonical.getName();
    }

    private String getMimeTypeForFile(File file) {
        if (file.isDirectory()) {
            return Document.MIME_TYPE_DIR;
        }
        String name = file.getName().toLowerCase(Locale.ROOT);
        if (name.endsWith(".pdf")) return "application/pdf";
        if (name.endsWith(".png")) return "image/png";
        if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
        int dot = name.lastIndexOf('.');
        if (dot >= 0 && dot < name.length() - 1) {
            String ext = name.substring(dot + 1);
            String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if (mime != null) return mime;
        }
        return "application/octet-stream";
    }

    private void includeFile(MatrixCursor result, File file, File vaultDir) throws IOException {
        String docId = getDocIdForFile(file, vaultDir);
        String mimeType = getMimeTypeForFile(file);
        int flags = 0;
        if (
            mimeType.startsWith("image/") ||
            "application/pdf".equals(mimeType)
        ) {
            flags |= Document.FLAG_SUPPORTS_THUMBNAIL;
        }

        MatrixCursor.RowBuilder row = result.newRow();
        row.add(Document.COLUMN_DOCUMENT_ID, docId);
        row.add(Document.COLUMN_DISPLAY_NAME, file.isDirectory() ? "Open Scanner" : file.getName());
        row.add(Document.COLUMN_SIZE, file.isDirectory() ? 0L : file.length());
        row.add(Document.COLUMN_MIME_TYPE, mimeType);
        row.add(Document.COLUMN_LAST_MODIFIED, file.lastModified());
        row.add(Document.COLUMN_FLAGS, flags);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Cursor queryRoots(String[] projection) throws FileNotFoundException {
        MatrixCursor result = new MatrixCursor(
            projection != null ? projection : DEFAULT_ROOT_PROJECTION
        );
        MatrixCursor.RowBuilder row = result.newRow();
        row.add(Root.COLUMN_ROOT_ID, ROOT_ID);
        row.add(Root.COLUMN_DOCUMENT_ID, ROOT_DOC_ID);
        row.add(Root.COLUMN_TITLE, "Open Scanner");
        row.add(Root.COLUMN_SUMMARY, "Dossier local privé");
        row.add(Root.COLUMN_FLAGS, Root.FLAG_LOCAL_ONLY);
        row.add(Root.COLUMN_MIME_TYPES, "application/pdf\nimage/jpeg\nimage/png");
        row.add(Root.COLUMN_ICON, R.mipmap.ic_launcher);
        return result;
    }

    @Override
    public Cursor queryDocument(String documentId, String[] projection)
        throws FileNotFoundException {
        MatrixCursor result = new MatrixCursor(
            projection != null ? projection : DEFAULT_DOCUMENT_PROJECTION
        );
        try {
            File vaultDir = getVaultRootDir();
            File file = getFileForDocumentId(documentId);
            includeFile(result, file, vaultDir);
        } catch (IOException e) {
            throw new FileNotFoundException("Unable to inspect vault document");
        }
        return result;
    }

    @Override
    public Cursor queryChildDocuments(
        String parentDocumentId,
        String[] projection,
        String sortOrder
    ) throws FileNotFoundException {
        MatrixCursor result = new MatrixCursor(
            projection != null ? projection : DEFAULT_DOCUMENT_PROJECTION
        );
        if (!ROOT_DOC_ID.equals(parentDocumentId)) {
            return result;
        }
        try {
            File vaultDir = getVaultRootDir();
            File[] files = vaultDir.listFiles();
            if (files != null) {
                Arrays.sort(
                    files,
                    (a, b) -> Long.compare(b.lastModified(), a.lastModified())
                );
                for (File f : files) {
                    if (
                        f.isFile() &&
                        !f.isHidden() &&
                        !".nomedia".equals(f.getName())
                    ) {
                        includeFile(result, f, vaultDir);
                    }
                }
            }
        } catch (IOException e) {
            throw new FileNotFoundException("Unable to list vault directory");
        }
        return result;
    }

    @Override
    public String getDocumentType(String documentId) throws FileNotFoundException {
        File file = getFileForDocumentId(documentId);
        return getMimeTypeForFile(file);
    }

    @Override
    public ParcelFileDescriptor openDocument(
        String documentId,
        String mode,
        CancellationSignal signal
    ) throws FileNotFoundException {
        if (!"r".equals(mode)) {
            throw new SecurityException("Read-only access permitted in local vault");
        }
        File file = getFileForDocumentId(documentId);
        if (file.isDirectory()) {
            throw new FileNotFoundException("Cannot open directory");
        }
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public android.content.res.AssetFileDescriptor openDocumentThumbnail(
        String documentId,
        Point sizeHint,
        CancellationSignal signal
    ) throws FileNotFoundException {
        File file = getFileForDocumentId(documentId);
        if (file.isDirectory()) {
            throw new FileNotFoundException("No thumbnail for directory");
        }
        int targetSize = sizeHint != null
            ? Math.max(96, Math.min(360, Math.max(sizeHint.x, sizeHint.y)))
            : 240;

        Bitmap thumb = decodeThumbnailBitmap(file, targetSize);
        if (thumb == null) {
            return super.openDocumentThumbnail(documentId, sizeHint, signal);
        }

        try {
            ParcelFileDescriptor[] pipe = ParcelFileDescriptor.createPipe();
            ParcelFileDescriptor readSide = pipe[0];
            ParcelFileDescriptor writeSide = pipe[1];
            new Thread(() -> {
                try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(writeSide)) {
                    thumb.compress(Bitmap.CompressFormat.JPEG, 82, out);
                    out.flush();
                } catch (IOException ignored) {
                    // Ignore pipe close errors
                } finally {
                    thumb.recycle();
                }
            }).start();
            return new android.content.res.AssetFileDescriptor(
                readSide,
                0,
                android.content.res.AssetFileDescriptor.UNKNOWN_LENGTH
            );
        } catch (IOException e) {
            thumb.recycle();
            throw new FileNotFoundException("Unable to stream thumbnail");
        }
    }

    private Bitmap decodeThumbnailBitmap(File file, int targetSize) {
        String mime = getMimeTypeForFile(file);
        if ("application/pdf".equals(mime)) {
            try (
                ParcelFileDescriptor pfd = ParcelFileDescriptor.open(
                    file,
                    ParcelFileDescriptor.MODE_READ_ONLY
                );
                PdfRenderer renderer = new PdfRenderer(pfd)
            ) {
                if (renderer.getPageCount() <= 0) return null;
                try (PdfRenderer.Page page = renderer.openPage(0)) {
                    int pw = Math.max(1, page.getWidth());
                    int ph = Math.max(1, page.getHeight());
                    float scale = Math.min((float) targetSize / pw, (float) targetSize / ph);
                    int w = Math.max(1, Math.round(pw * scale));
                    int h = Math.max(1, Math.round(ph * scale));
                    Bitmap bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                    bmp.eraseColor(Color.WHITE);
                    page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    return bmp;
                }
            } catch (Exception | OutOfMemoryError e) {
                return null;
            }
        }

        if (mime.startsWith("image/")) {
            try {
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
                int inSample = 1;
                int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                while (maxDim / inSample > targetSize * 2) {
                    inSample *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = inSample;
                return BitmapFactory.decodeFile(file.getAbsolutePath(), opts);
            } catch (Exception | OutOfMemoryError e) {
                return null;
            }
        }
        return null;
    }
}
