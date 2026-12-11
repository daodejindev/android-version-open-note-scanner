package com.todobom.opennotescanner;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraControl;
import androidx.camera.core.CameraInfoUnavailableException;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.FocusMeteringResult;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private final Object exportLock = new Object();
    private String pendingCallbackId = null;
    private byte[] pendingExportBytes = null;
    private final Object captureLock = new Object();
    private String pendingCaptureCallbackId = null;

    private PreviewView previewView;
    private ProcessCameraProvider cameraProvider;
    private ImageCapture imageCapture;
    private ImageAnalysis imageAnalysis;
    private Camera camera;
    private volatile boolean embeddedCameraDesired = false;
    private volatile boolean embeddedCameraActive = false;
    private volatile boolean isCapturingStill = false;
    private volatile boolean previewFrameInFlight = false;
    private volatile long lastPreviewFrameDispatchMs = 0L;
    private volatile boolean torchEnabled = false;
    private double vpNormLeft = 0.0;
    private double vpNormTop = 0.08;
    private double vpNormWidth = 1.0;
    private double vpNormHeight = 0.72;
    private float lastFocusNormX = 0.5f;
    private float lastFocusNormY = 0.5f;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService cameraExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService analysisExecutor = Executors.newSingleThreadExecutor();

    private final ActivityResultLauncher<String> cameraPermissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                if (granted) {
                    if (embeddedCameraDesired) {
                        bindEmbeddedCameraX();
                    }
                } else {
                    embeddedCameraDesired = false;
                    notifyNativeCameraState(
                        "denied",
                        "Permission caméra refusée. Autorisez la caméra dans les paramètres."
                    );
                }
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
                    notifyExportResult(callbackId, false, true);
                }
            }
        );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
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

            // Transparent WebView background allows embedded CameraX PreviewView behind it
            webView.setBackgroundColor(Color.TRANSPARENT);
            setupEmbeddedPreviewBehindWebView(webView);

            webView.addJavascriptInterface(
                new LocalAppVaultBridge(),
                "AndroidLocalSaver"
            );
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        stopEmbeddedCameraInternal(false);
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        stopEmbeddedCameraInternal(true);
        cameraExecutor.shutdownNow();
        analysisExecutor.shutdownNow();
        CapturedImageStore.clear();
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().clearFormData();
        }
        super.onDestroy();
    }

    private void setupEmbeddedPreviewBehindWebView(WebView webView) {
        if (!(webView.getParent() instanceof ViewGroup)) return;
        ViewGroup parent = (ViewGroup) webView.getParent();

        previewView = new PreviewView(this);
        previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        previewView.setScaleType(PreviewView.ScaleType.FIT_CENTER);
        previewView.setVisibility(View.GONE);
        parent.addView(previewView, 0);
        applyPreviewViewport();
    }

    private void applyPreviewViewport() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (previewView == null || webView == null) return;
        int totalW = webView.getWidth();
        int totalH = webView.getHeight();
        if (totalW <= 0 || totalH <= 0) {
            totalW = getResources().getDisplayMetrics().widthPixels;
            totalH = getResources().getDisplayMetrics().heightPixels;
        }
        int left = Math.max(0, (int) Math.round(vpNormLeft * totalW));
        int top = Math.max(0, (int) Math.round(vpNormTop * totalH));
        int width = Math.max(1, (int) Math.round(vpNormWidth * totalW));
        int height = Math.max(1, (int) Math.round(vpNormHeight * totalH));

        ViewGroup.LayoutParams rawLp = previewView.getLayoutParams();
        if (rawLp instanceof ViewGroup.MarginLayoutParams) {
            ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) rawLp;
            lp.width = width;
            lp.height = height;
            lp.leftMargin = left;
            lp.topMargin = top;
            previewView.setLayoutParams(lp);
        }
    }

    private void startEmbeddedCameraFlow() {
        embeddedCameraDesired = true;
        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            bindEmbeddedCameraX();
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA);
        }
    }

    private void bindEmbeddedCameraX() {
        if (previewView == null || !embeddedCameraDesired || isFinishing() || isDestroyed()) {
            return;
        }
        applyPreviewViewport();
        previewView.setVisibility(View.VISIBLE);

        ListenableFuture<ProcessCameraProvider> future =
            ProcessCameraProvider.getInstance(this);
        future.addListener(
            () -> {
                if (!embeddedCameraDesired || isFinishing() || isDestroyed()) {
                    return;
                }
                try {
                    cameraProvider = future.get();
                    bindUseCases(cameraProvider);
                } catch (Exception e) {
                    embeddedCameraActive = false;
                    notifyNativeCameraState(
                        "error",
                        "Impossible d'ouvrir la caméra principale"
                    );
                }
            },
            ContextCompat.getMainExecutor(this)
        );
    }

    private CameraSelector activeSelector = CameraSelector.DEFAULT_BACK_CAMERA;
    private boolean usingBitmapFallbackAnalysis = false;
    private final Runnable bitmapFallbackRunnable = new Runnable() {
        @Override
        public void run() {
            if (!embeddedCameraActive || !usingBitmapFallbackAnalysis || previewView == null) {
                return;
            }
            long now = System.currentTimeMillis();
            if (
                !isCapturingStill &&
                !previewFrameInFlight &&
                (now - lastPreviewFrameDispatchMs) >= 320L &&
                previewView.getWidth() > 0 &&
                previewView.getHeight() > 0
            ) {
                try {
                    Bitmap bmp = previewView.getBitmap();
                    if (bmp != null) {
                        int bw = bmp.getWidth();
                        int bh = bmp.getHeight();
                        float scale = Math.min(1f, 440f / Math.max(bw, bh));
                        Bitmap scaled = scale < 0.999f
                            ? Bitmap.createScaledBitmap(
                                bmp,
                                Math.max(1, Math.round(bw * scale)),
                                Math.max(1, Math.round(bh * scale)),
                                true
                            )
                            : bmp;
                        if (scaled != bmp) bmp.recycle();
                        int outW = scaled.getWidth();
                        int outH = scaled.getHeight();
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        scaled.compress(Bitmap.CompressFormat.JPEG, 70, baos);
                        scaled.recycle();
                        String dataUrl =
                            "data:image/jpeg;base64," +
                            Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                        previewFrameInFlight = true;
                        lastPreviewFrameDispatchMs = now;
                        notifyPreviewFrame(dataUrl, outW, outH);
                    }
                } catch (OutOfMemoryError | Exception ignored) {
                    previewFrameInFlight = false;
                }
            }
            if (embeddedCameraActive && usingBitmapFallbackAnalysis) {
                mainHandler.postDelayed(this, 340L);
            }
        }
    };

    private void bindUseCases(@NonNull ProcessCameraProvider provider) {
        provider.unbindAll();
        mainHandler.removeCallbacks(bitmapFallbackRunnable);
        usingBitmapFallbackAnalysis = false;

        ResolutionSelector previewResolutionSelector = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .build();

        Preview preview = new Preview.Builder()
            .setResolutionSelector(previewResolutionSelector)
            .build();
        preview.setSurfaceProvider(previewView.getSurfaceProvider());

        ResolutionSelector captureResolutionSelector = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .setResolutionStrategy(ResolutionStrategy.HIGHEST_AVAILABLE_STRATEGY)
            .build();

        imageCapture = new ImageCapture.Builder()
            .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
            .setResolutionSelector(captureResolutionSelector)
            .build();

        ResolutionSelector analysisResolutionSelector = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .build();

        imageAnalysis = new ImageAnalysis.Builder()
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            .setResolutionSelector(analysisResolutionSelector)
            .build();

        imageAnalysis.setAnalyzer(analysisExecutor, this::analyzePreviewFrame);

        // Always use the primary highest-quality rear camera by default
        CameraSelector selector = CameraSelector.DEFAULT_BACK_CAMERA;
        try {
            if (!provider.hasCamera(selector)) {
                selector = CameraSelector.DEFAULT_FRONT_CAMERA;
            }
        } catch (CameraInfoUnavailableException ignored) {
            selector = CameraSelector.DEFAULT_BACK_CAMERA;
        }
        activeSelector = selector;

        try {
            camera = provider.bindToLifecycle(
                this,
                selector,
                preview,
                imageCapture,
                imageAnalysis
            );
        } catch (IllegalArgumentException unsupported3Streams) {
            // Fallback for LEGACY/LIMITED Camera2 tablets supporting only Preview + ImageCapture
            provider.unbindAll();
            imageAnalysis.clearAnalyzer();
            imageAnalysis = null;
            camera = provider.bindToLifecycle(this, selector, preview, imageCapture);
            usingBitmapFallbackAnalysis = true;
            mainHandler.postDelayed(bitmapFallbackRunnable, 400L);
        }

        embeddedCameraActive = true;
        previewFrameInFlight = false;
        if (torchEnabled && camera.getCameraInfo().hasFlashUnit()) {
            camera.getCameraControl().enableTorch(true);
        }
        notifyNativeCameraState("ready", "");
    }

    private void rebindTwoUseCasesOnly() {
        if (cameraProvider == null || previewView == null) return;
        mainHandler.removeCallbacks(bitmapFallbackRunnable);
        if (imageAnalysis != null) {
            imageAnalysis.clearAnalyzer();
            imageAnalysis = null;
        }
        cameraProvider.unbindAll();

        ResolutionSelector previewResolutionSelector = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .build();
        Preview preview = new Preview.Builder()
            .setResolutionSelector(previewResolutionSelector)
            .build();
        preview.setSurfaceProvider(previewView.getSurfaceProvider());

        ResolutionSelector captureResolutionSelector = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .setResolutionStrategy(ResolutionStrategy.HIGHEST_AVAILABLE_STRATEGY)
            .build();
        imageCapture = new ImageCapture.Builder()
            .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
            .setResolutionSelector(captureResolutionSelector)
            .build();

        camera = cameraProvider.bindToLifecycle(
            this,
            activeSelector != null ? activeSelector : CameraSelector.DEFAULT_BACK_CAMERA,
            preview,
            imageCapture
        );
        usingBitmapFallbackAnalysis = true;
        embeddedCameraActive = true;
        if (torchEnabled && camera.getCameraInfo().hasFlashUnit()) {
            camera.getCameraControl().enableTorch(true);
        }
        mainHandler.postDelayed(bitmapFallbackRunnable, 400L);
    }

    private void stopEmbeddedCameraInternal(boolean clearDesired) {
        if (clearDesired) {
            embeddedCameraDesired = false;
        }
        mainHandler.removeCallbacks(bitmapFallbackRunnable);
        usingBitmapFallbackAnalysis = false;
        embeddedCameraActive = false;
        isCapturingStill = false;
        previewFrameInFlight = false;
        torchEnabled = false;
        String abortedCaptureId;
        synchronized (captureLock) {
            abortedCaptureId = pendingCaptureCallbackId;
            pendingCaptureCallbackId = null;
        }
        if (abortedCaptureId != null) {
            CapturedImageStore.clear();
            notifyNativeCaptureResult(abortedCaptureId, false, "Caméra interrompue");
        }
        if (camera != null && camera.getCameraInfo().hasFlashUnit()) {
            try {
                camera.getCameraControl().enableTorch(false);
            } catch (Exception ignored) {
                // Ignore torch reset errors on teardown
            }
        }
        if (imageAnalysis != null) {
            imageAnalysis.clearAnalyzer();
            imageAnalysis = null;
        }
        if (cameraProvider != null) {
            try {
                cameraProvider.unbindAll();
            } catch (Exception ignored) {
                // Ignore unbind errors on teardown
            }
        }
        camera = null;
        imageCapture = null;
        if (previewView != null) {
            previewView.setVisibility(View.GONE);
        }
    }

    private void analyzePreviewFrame(@NonNull ImageProxy image) {
        try {
            long now = System.currentTimeMillis();
            if (
                !embeddedCameraActive ||
                isCapturingStill ||
                (previewFrameInFlight && (now - lastPreviewFrameDispatchMs) < 900L) ||
                (now - lastPreviewFrameDispatchMs) < 280L
            ) {
                return;
            }

            ImageProxy.PlaneProxy plane = image.getPlanes()[0];
            ByteBuffer buffer = plane.getBuffer();
            int width = image.getWidth();
            int height = image.getHeight();
            int pixelStride = plane.getPixelStride();
            int rowStride = plane.getRowStride();
            if (width <= 0 || height <= 0 || pixelStride <= 0) {
                return;
            }

            Bitmap rawBmp;
            int rowPaddingBytes = rowStride - pixelStride * width;
            if (rowPaddingBytes == 0) {
                rawBmp = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
                buffer.rewind();
                rawBmp.copyPixelsFromBuffer(buffer);
            } else {
                int strideWidth = Math.max(width, rowStride / pixelStride);
                Bitmap padded = Bitmap.createBitmap(
                    strideWidth,
                    height,
                    Bitmap.Config.ARGB_8888
                );
                buffer.rewind();
                padded.copyPixelsFromBuffer(buffer);
                rawBmp = Bitmap.createBitmap(padded, 0, 0, width, height);
                if (padded != rawBmp) {
                    padded.recycle();
                }
            }

            int rotation = image.getImageInfo().getRotationDegrees();
            int uprightW = (rotation == 90 || rotation == 270) ? height : width;
            int uprightH = (rotation == 90 || rotation == 270) ? width : height;
            float downScale = Math.min(1f, 480f / Math.max(uprightW, uprightH));

            Matrix m = new Matrix();
            if (rotation != 0) {
                m.postRotate(rotation);
            }
            if (downScale < 0.999f) {
                m.postScale(downScale, downScale);
            }

            Bitmap finalBmp = (rotation != 0 || downScale < 0.999f)
                ? Bitmap.createBitmap(rawBmp, 0, 0, width, height, m, true)
                : rawBmp;
            if (finalBmp != rawBmp) {
                rawBmp.recycle();
            }

            int outW = finalBmp.getWidth();
            int outH = finalBmp.getHeight();
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            finalBmp.compress(Bitmap.CompressFormat.JPEG, 70, baos);
            finalBmp.recycle();

            String dataUrl =
                "data:image/jpeg;base64," +
                Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);

            previewFrameInFlight = true;
            lastPreviewFrameDispatchMs = now;
            notifyPreviewFrame(dataUrl, outW, outH);
        } catch (OutOfMemoryError | Exception ignored) {
            previewFrameInFlight = false;
        } finally {
            image.close();
        }
    }

    private void triggerFocusAtNormalized(
        double normX,
        double normY,
        String callbackId
    ) {
        if (previewView == null || camera == null || !embeddedCameraActive || isCapturingStill) {
            if (callbackId != null && !callbackId.isEmpty()) {
                notifyNativeFocusResult(callbackId, false, normX, normY);
            }
            return;
        }

        float clampedX = (float) Math.max(0.05, Math.min(0.95, normX));
        float clampedY = (float) Math.max(0.05, Math.min(0.95, normY));
        lastFocusNormX = clampedX;
        lastFocusNormY = clampedY;

        int pvW = Math.max(1, previewView.getWidth());
        int pvH = Math.max(1, previewView.getHeight());
        MeteringPoint point = previewView
            .getMeteringPointFactory()
            .createPoint(clampedX * pvW, clampedY * pvH);

        FocusMeteringAction action = new FocusMeteringAction.Builder(
            point,
            FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE
        )
            .setAutoCancelDuration(3, TimeUnit.SECONDS)
            .build();

        ListenableFuture<FocusMeteringResult> future =
            camera.getCameraControl().startFocusAndMetering(action);

        if (callbackId == null || callbackId.isEmpty()) {
            return;
        }

        final AtomicBoolean done = new AtomicBoolean(false);
        final Runnable timeoutTask = () -> {
            if (done.compareAndSet(false, true)) {
                notifyNativeFocusResult(callbackId, true, clampedX, clampedY);
            }
        };
        mainHandler.postDelayed(timeoutTask, 1200);

        future.addListener(
            () -> {
                mainHandler.removeCallbacks(timeoutTask);
                if (!done.compareAndSet(false, true)) return;
                boolean ok = true;
                try {
                    FocusMeteringResult res = future.get();
                    ok = res != null && res.isFocusSuccessful();
                } catch (Exception ignored) {
                    ok = false;
                }
                notifyNativeFocusResult(callbackId, ok, clampedX, clampedY);
            },
            ContextCompat.getMainExecutor(this)
        );
    }

    private void captureEmbeddedStill(String callbackId, boolean skipAutofocus) {
        captureEmbeddedStillInternal(callbackId, skipAutofocus, true);
    }

    private void captureEmbeddedStillInternal(
        String callbackId,
        boolean skipAutofocus,
        boolean allowTwoStreamRetry
    ) {
        if (
            imageCapture == null ||
            camera == null ||
            !embeddedCameraActive ||
            previewView == null
        ) {
            synchronized (captureLock) {
                pendingCaptureCallbackId = null;
            }
            isCapturingStill = false;
            notifyNativeCaptureResult(callbackId, false, "Caméra non prête");
            return;
        }

        isCapturingStill = true;
        final AtomicBoolean taken = new AtomicBoolean(false);
        final Runnable doTake = () -> {
            if (!taken.compareAndSet(false, true) || isFinishing() || isDestroyed()) {
                return;
            }
            if (imageCapture == null) {
                isCapturingStill = false;
                synchronized (captureLock) {
                    pendingCaptureCallbackId = null;
                }
                notifyNativeCaptureResult(callbackId, false, "Capture interrompue");
                return;
            }
            imageCapture.takePicture(
                ContextCompat.getMainExecutor(this),
                new ImageCapture.OnImageCapturedCallback() {
                    @Override
                    public void onCaptureSuccess(@NonNull ImageProxy image) {
                        final int rotDeg = image.getImageInfo().getRotationDegrees();
                        ByteBuffer buffer = image.getPlanes()[0].getBuffer();
                        final byte[] rawJpeg = new byte[buffer.remaining()];
                        buffer.get(rawJpeg);
                        image.close();

                        cameraExecutor.execute(() -> {
                            byte[] cleanBytes = normalizeOrientationAndStripExif(
                                rawJpeg,
                                rotDeg
                            );
                            runOnUiThread(() -> {
                                isCapturingStill = false;
                                synchronized (captureLock) {
                                    pendingCaptureCallbackId = null;
                                }
                                if (cleanBytes != null && cleanBytes.length > 0) {
                                    CapturedImageStore.set(cleanBytes);
                                    notifyNativeCaptureResult(callbackId, true, "");
                                } else {
                                    CapturedImageStore.clear();
                                    notifyNativeCaptureResult(callbackId, false, "Image vide");
                                }
                            });
                        });
                    }

                    @Override
                    public void onError(@NonNull ImageCaptureException exception) {
                        if (allowTwoStreamRetry && imageAnalysis != null && cameraProvider != null) {
                            try {
                                rebindTwoUseCasesOnly();
                                mainHandler.postDelayed(
                                    () -> captureEmbeddedStillInternal(callbackId, true, false),
                                    220L
                                );
                                return;
                            } catch (Exception ignored) {
                                // Fall through to error notification
                            }
                        }
                        isCapturingStill = false;
                        synchronized (captureLock) {
                            pendingCaptureCallbackId = null;
                        }
                        CapturedImageStore.clear();
                        notifyNativeCaptureResult(
                            callbackId,
                            false,
                            exception.getMessage() != null ? exception.getMessage() : "Erreur CameraX"
                        );
                    }
                }
            );
        };

        int pvW = previewView.getWidth();
        int pvH = previewView.getHeight();
        if (skipAutofocus || pvW <= 1 || pvH <= 1) {
            doTake.run();
            return;
        }

        CameraControl control = camera.getCameraControl();
        MeteringPoint focusPt = previewView
            .getMeteringPointFactory()
            .createPoint(lastFocusNormX * pvW, lastFocusNormY * pvH);
        FocusMeteringAction afAction = new FocusMeteringAction.Builder(
            focusPt,
            FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE
        )
            .setAutoCancelDuration(3, TimeUnit.SECONDS)
            .build();

        mainHandler.postDelayed(doTake, 950);
        ListenableFuture<FocusMeteringResult> afFuture =
            control.startFocusAndMetering(afAction);
        afFuture.addListener(
            () -> {
                mainHandler.removeCallbacks(doTake);
                doTake.run();
            },
            ContextCompat.getMainExecutor(this)
        );
    }

    private byte[] normalizeOrientationAndStripExif(byte[] rawJpeg, int rotationDegrees) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(rawJpeg, 0, rawJpeg.length, bounds);
            int inSample = 1;
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            while (maxDim / inSample > 4200) {
                inSample *= 2;
            }

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = inSample;
            opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap decoded = BitmapFactory.decodeByteArray(
                rawJpeg,
                0,
                rawJpeg.length,
                opts
            );
            if (decoded == null) return rawJpeg;

            Bitmap oriented = decoded;
            if (rotationDegrees != 0) {
                Matrix m = new Matrix();
                m.postRotate(rotationDegrees);
                oriented = Bitmap.createBitmap(
                    decoded,
                    0,
                    0,
                    decoded.getWidth(),
                    decoded.getHeight(),
                    m,
                    true
                );
                if (oriented != decoded) {
                    decoded.recycle();
                }
            }

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            oriented.compress(Bitmap.CompressFormat.JPEG, 92, baos);
            oriented.recycle();
            return baos.toByteArray();
        } catch (OutOfMemoryError | Exception e) {
            return rawJpeg;
        }
    }

    private File getOrCreatePrivateAppFolder(String rawFolder) throws IOException {
        String safeFolder = AppVaultDocumentsProvider.sanitizeFolderName(rawFolder);
        AppVaultDocumentsProvider.setActiveFolder(this, safeFolder);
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

    private File resolveConfinedFile(File appDir, String rawFileName)
        throws IOException {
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

    private void notifyNativeCaptureResult(
        String callbackId,
        boolean ok,
        String errorMsg
    ) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String js =
            "window.__onAndroidNativeCapture && window.__onAndroidNativeCapture(" +
            JSONObject.quote(callbackId) +
            "," +
            ok +
            "," +
            JSONObject.quote(errorMsg != null ? errorMsg : "") +
            ")";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void notifyNativeCameraState(String state, String message) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String js =
            "window.__onNativeCameraState && window.__onNativeCameraState(" +
            JSONObject.quote(state) +
            "," +
            JSONObject.quote(message != null ? message : "") +
            ")";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void notifyNativeFocusResult(
        String callbackId,
        boolean success,
        double normX,
        double normY
    ) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String js =
            "window.__onNativeFocusResult && window.__onNativeFocusResult(" +
            JSONObject.quote(callbackId) +
            "," +
            success +
            "," +
            normX +
            "," +
            normY +
            ")";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void notifyPreviewFrame(String dataUrl, int width, int height) {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            previewFrameInFlight = false;
            return;
        }
        final String js =
            "window.__onNativePreviewFrame && window.__onNativePreviewFrame(" +
            JSONObject.quote(dataUrl) +
            "," +
            width +
            "," +
            height +
            ")";
        webView.post(() -> {
            if (embeddedCameraActive) {
                webView.evaluateJavascript(js, null);
            } else {
                previewFrameInFlight = false;
            }
        });
    }

    private static String sanitizeFileName(String name) {
        if (name == null || name.trim().isEmpty()) {
            return "scan-" + System.currentTimeMillis() + ".bin";
        }
        String base = new File(name).getName();
        String cleaned = base.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (
            cleaned.isEmpty() ||
            cleaned.equals(".") ||
            cleaned.equals("..") ||
            cleaned.equals(".nomedia")
        ) {
            return "scan-" + System.currentTimeMillis() + ".bin";
        }
        return cleaned;
    }

    private class LocalAppVaultBridge {

        @JavascriptInterface
        public boolean hasEmbeddedCamera() {
            return true;
        }

        @JavascriptInterface
        public void startEmbeddedCamera() {
            runOnUiThread(MainActivity.this::startEmbeddedCameraFlow);
        }

        @JavascriptInterface
        public void stopEmbeddedCamera() {
            runOnUiThread(() -> stopEmbeddedCameraInternal(true));
        }

        @JavascriptInterface
        public void setCameraViewport(
            double normLeft,
            double normTop,
            double normWidth,
            double normHeight
        ) {
            vpNormLeft = Math.max(0.0, Math.min(1.0, normLeft));
            vpNormTop = Math.max(0.0, Math.min(1.0, normTop));
            vpNormWidth = Math.max(0.05, Math.min(1.0, normWidth));
            vpNormHeight = Math.max(0.05, Math.min(1.0, normHeight));
            runOnUiThread(MainActivity.this::applyPreviewViewport);
        }

        @JavascriptInterface
        public void focusEmbeddedCameraAt(
            double normX,
            double normY,
            String callbackId
        ) {
            runOnUiThread(() -> triggerFocusAtNormalized(normX, normY, callbackId));
        }

        @JavascriptInterface
        public boolean toggleEmbeddedTorch(boolean enabled) {
            if (camera == null || !camera.getCameraInfo().hasFlashUnit()) {
                torchEnabled = false;
                return false;
            }
            torchEnabled = enabled;
            runOnUiThread(() -> {
                if (camera != null && camera.getCameraInfo().hasFlashUnit()) {
                    camera.getCameraControl().enableTorch(enabled);
                }
            });
            return true;
        }

        @JavascriptInterface
        public void notifyPreviewFrameAck() {
            previewFrameInFlight = false;
        }

        @JavascriptInterface
        public void captureEmbeddedHighResPhoto(
            String callbackId,
            boolean skipAutofocus
        ) {
            synchronized (captureLock) {
                if (pendingCaptureCallbackId != null) {
                    notifyNativeCaptureResult(callbackId, false, "Capture déjà en cours");
                    return;
                }
                pendingCaptureCallbackId = callbackId;
            }
            CapturedImageStore.clear();
            runOnUiThread(() -> captureEmbeddedStill(callbackId, skipAutofocus));
        }

        @JavascriptInterface
        public void captureHighResPhoto(String callbackId) {
            captureEmbeddedHighResPhoto(callbackId, false);
        }

        @JavascriptInterface
        public String consumePendingCaptureDataUrl() {
            byte[] jpegBytes = CapturedImageStore.consume();
            if (jpegBytes == null || jpegBytes.length == 0) {
                return "";
            }
            return (
                "data:image/jpeg;base64," +
                Base64.encodeToString(jpegBytes, Base64.NO_WRAP)
            );
        }

        @JavascriptInterface
        public void setActiveAppFolder(String rawFolder) {
            AppVaultDocumentsProvider.setActiveFolder(MainActivity.this, rawFolder);
            AppVaultDocumentsProvider.notifyVaultChanged(MainActivity.this);
        }

        @JavascriptInterface
        public boolean hasAppFolderFile(String rawFolder, String rawFileName) {
            try {
                File appDir = getOrCreatePrivateAppFolder(rawFolder);
                File target = resolveConfinedFile(appDir, rawFileName);
                return target.exists() && target.isFile() && target.length() > 0;
            } catch (Exception e) {
                return false;
            }
        }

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
                AppVaultDocumentsProvider.notifyVaultChanged(MainActivity.this);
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
                boolean ok = !target.exists() || target.delete();
                AppVaultDocumentsProvider.notifyVaultChanged(MainActivity.this);
                return ok;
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
                AppVaultDocumentsProvider.notifyVaultChanged(MainActivity.this);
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
                    boolean saved = saveToAppFolder(
                        "OpenNoteScanner_Exports",
                        safeName,
                        base64Data
                    );
                    notifyExportResult(callbackId, saved, false);
                }
            });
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
