package com.todobom.opennotescanner;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraControl;
import androidx.camera.core.CameraInfoUnavailableException;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.FocusMeteringAction;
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
import com.google.common.util.concurrent.ListenableFuture;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 100% offline native CameraX full-resolution capture Activity:
 * - Separates Preview from ImageCapture (CAPTURE_MODE_MAXIMIZE_QUALITY)
 * - Uses 4:3 sensor aspect ratio & highest available JPEG resolution
 * - Triggers autofocus lock before capture + tap-to-focus on PreviewView
 * - Processes captured ImageProxy strictly in RAM and strips EXIF/GPS metadata
 * - Never writes to MediaStore, Gallery, or external storage
 */
public class NativeCameraXActivity extends AppCompatActivity {

    private PreviewView previewView;
    private ImageCapture imageCapture;
    private Camera camera;
    private TextView statusBadge;
    private TextView flashBtn;
    private View shutterBtn;

    private final ExecutorService imageExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean torchEnabled = false;
    private boolean isCapturing = false;

    private final ActivityResultLauncher<String> permissionLauncher =
        registerForActivityResult(
            new ActivityResultContracts.RequestPermission(),
            granted -> {
                if (granted) {
                    startCameraX();
                } else {
                    Toast.makeText(
                        this,
                        "Permission caméra requise pour scanner",
                        Toast.LENGTH_SHORT
                    ).show();
                    setResult(RESULT_CANCELED);
                    finish();
                }
            }
        );

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CapturedImageStore.clear();
        buildUi();

        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            startCameraX();
        } else {
            permissionLauncher.launch(Manifest.permission.CAMERA);
        }
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        imageExecutor.shutdownNow();
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0D0D0F"));

        previewView = new PreviewView(this);
        previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        previewView.setScaleType(PreviewView.ScaleType.FIT_CENTER);
        FrameLayout.LayoutParams previewLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT
        );
        previewLp.topMargin = dp(56);
        previewLp.bottomMargin = dp(126);
        root.addView(previewView, previewLp);

        previewView.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_UP && camera != null && !isCapturing) {
                MeteringPoint point = previewView
                    .getMeteringPointFactory()
                    .createPoint(event.getX(), event.getY());
                FocusMeteringAction action = new FocusMeteringAction.Builder(
                    point,
                    FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE
                )
                    .setAutoCancelDuration(3, TimeUnit.SECONDS)
                    .build();
                camera.getCameraControl().startFocusAndMetering(action);
                if (statusBadge != null) {
                    statusBadge.setText("Mise au point...");
                }
            }
            return true;
        });

        // Top Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(Color.parseColor("#0D0D0F"));
        topBar.setPadding(dp(12), dp(8), dp(12), dp(8));
        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            dp(56),
            Gravity.TOP
        );

        TextView closeBtn = new TextView(this);
        closeBtn.setText("Annuler");
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        closeBtn.setPadding(dp(12), dp(8), dp(12), dp(8));
        closeBtn.setOnClickListener(v -> {
            CapturedImageStore.clear();
            setResult(RESULT_CANCELED);
            finish();
        });
        topBar.addView(closeBtn);

        TextView titleView = new TextView(this);
        titleView.setText("Photo HD · 4:3");
        titleView.setTextColor(Color.parseColor("#F46B7A"));
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        );
        topBar.addView(titleView, titleLp);

        flashBtn = new TextView(this);
        flashBtn.setText("Flash : Off");
        flashBtn.setTextColor(Color.LTGRAY);
        flashBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        flashBtn.setPadding(dp(12), dp(8), dp(12), dp(8));
        flashBtn.setOnClickListener(v -> toggleTorch());
        topBar.addView(flashBtn);

        root.addView(topBar, topLp);

        // Status guidance chip
        statusBadge = new TextView(this);
        statusBadge.setText("Éloignez à 15–25 cm · Touchez pour faire le point");
        statusBadge.setTextColor(Color.WHITE);
        statusBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        statusBadge.setPadding(dp(12), dp(6), dp(12), dp(6));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#CC18181B"));
        badgeBg.setCornerRadius(dp(10));
        badgeBg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        statusBadge.setBackground(badgeBg);
        FrameLayout.LayoutParams badgeLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.CENTER_HORIZONTAL
        );
        badgeLp.topMargin = dp(68);
        root.addView(statusBadge, badgeLp);

        // Bottom shutter bar
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.VERTICAL);
        bottomBar.setGravity(Gravity.CENTER);
        bottomBar.setBackgroundColor(Color.parseColor("#0D0D0F"));
        bottomBar.setPadding(dp(16), dp(12), dp(16), dp(16));
        FrameLayout.LayoutParams bottomLp = new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            dp(126),
            Gravity.BOTTOM
        );

        FrameLayout shutterOuter = new FrameLayout(this);
        GradientDrawable outerRing = new GradientDrawable();
        outerRing.setShape(GradientDrawable.OVAL);
        outerRing.setColor(Color.TRANSPARENT);
        outerRing.setStroke(dp(4), Color.WHITE);
        shutterOuter.setBackground(outerRing);
        int outerSize = dp(74);
        LinearLayout.LayoutParams outerLp = new LinearLayout.LayoutParams(outerSize, outerSize);

        shutterBtn = new View(this);
        GradientDrawable innerCircle = new GradientDrawable();
        innerCircle.setShape(GradientDrawable.OVAL);
        innerCircle.setColor(Color.parseColor("#C93B4B"));
        shutterBtn.setBackground(innerCircle);
        int innerSize = dp(58);
        FrameLayout.LayoutParams innerLp = new FrameLayout.LayoutParams(
            innerSize,
            innerSize,
            Gravity.CENTER
        );
        shutterOuter.addView(shutterBtn, innerLp);
        shutterOuter.setOnClickListener(v -> triggerAutofocusAndCapture());

        bottomBar.addView(shutterOuter, outerLp);
        root.addView(bottomBar, bottomLp);

        setContentView(root);
    }

    private void startCameraX() {
        ListenableFuture<ProcessCameraProvider> cameraProviderFuture =
            ProcessCameraProvider.getInstance(this);

        cameraProviderFuture.addListener(
            () -> {
                try {
                    ProcessCameraProvider cameraProvider = cameraProviderFuture.get();
                    bindCameraUseCases(cameraProvider);
                } catch (Exception e) {
                    Toast.makeText(
                        this,
                        "Impossible d'ouvrir la caméra HD",
                        Toast.LENGTH_SHORT
                    ).show();
                    setResult(RESULT_CANCELED);
                    finish();
                }
            },
            ContextCompat.getMainExecutor(this)
        );
    }

    private void bindCameraUseCases(@NonNull ProcessCameraProvider cameraProvider) {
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

        CameraSelector selector = CameraSelector.DEFAULT_BACK_CAMERA;
        try {
            if (!cameraProvider.hasCamera(selector)) {
                selector = CameraSelector.DEFAULT_FRONT_CAMERA;
            }
        } catch (CameraInfoUnavailableException ignored) {
            selector = CameraSelector.DEFAULT_BACK_CAMERA;
        }

        camera = cameraProvider.bindToLifecycle(this, selector, preview, imageCapture);
    }

    private void toggleTorch() {
        if (camera == null || !camera.getCameraInfo().hasFlashUnit()) {
            Toast.makeText(this, "Flash indisponible", Toast.LENGTH_SHORT).show();
            return;
        }
        torchEnabled = !torchEnabled;
        camera.getCameraControl().enableTorch(torchEnabled);
        flashBtn.setText(torchEnabled ? "Flash : On" : "Flash : Off");
        flashBtn.setTextColor(torchEnabled ? Color.parseColor("#F46B7A") : Color.LTGRAY);
    }

    private void triggerAutofocusAndCapture() {
        if (isCapturing || imageCapture == null || camera == null) return;
        isCapturing = true;
        shutterBtn.setAlpha(0.5f);
        statusBadge.setText("Mise au point et capture pleine résolution...");

        CameraControl control = camera.getCameraControl();
        MeteringPoint centerPoint = previewView
            .getMeteringPointFactory()
            .createPoint(previewView.getWidth() / 2f, previewView.getHeight() / 2f);
        FocusMeteringAction afAction = new FocusMeteringAction.Builder(
            centerPoint,
            FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE
        )
            .setAutoCancelDuration(3, TimeUnit.SECONDS)
            .build();

        final AtomicBoolean captureStarted = new AtomicBoolean(false);
        final Runnable executeTakePicture = () -> {
            if (!captureStarted.compareAndSet(false, true) || isFinishing() || isDestroyed()) {
                return;
            }
            captureHighResStill();
        };

        // Safety fallback so shutter never hangs on fixed-focus lenses
        mainHandler.postDelayed(executeTakePicture, 1100);

        ListenableFuture<?> afFuture = control.startFocusAndMetering(afAction);
        afFuture.addListener(
            () -> {
                mainHandler.removeCallbacks(executeTakePicture);
                executeTakePicture.run();
            },
            ContextCompat.getMainExecutor(this)
        );
    }

    private void captureHighResStill() {
        if (imageCapture == null) {
            resetCaptureState();
            return;
        }
        imageCapture.takePicture(
            ContextCompat.getMainExecutor(this),
            new ImageCapture.OnImageCapturedCallback() {
                @Override
                public void onCaptureSuccess(@NonNull ImageProxy image) {
                    final int rotationDegrees = image.getImageInfo().getRotationDegrees();
                    ByteBuffer buffer = image.getPlanes()[0].getBuffer();
                    final byte[] rawJpeg = new byte[buffer.remaining()];
                    buffer.get(rawJpeg);
                    image.close();

                    imageExecutor.execute(() -> {
                        byte[] cleanBytes = normalizeOrientationAndStripExif(
                            rawJpeg,
                            rotationDegrees
                        );
                        runOnUiThread(() -> {
                            if (cleanBytes != null) {
                                CapturedImageStore.set(cleanBytes);
                                setResult(RESULT_OK);
                                finish();
                            } else {
                                Toast.makeText(
                                    NativeCameraXActivity.this,
                                    "Échec de lecture de l'image capturée",
                                    Toast.LENGTH_SHORT
                                ).show();
                                resetCaptureState();
                            }
                        });
                    });
                }

                @Override
                public void onError(@NonNull ImageCaptureException exception) {
                    Toast.makeText(
                        NativeCameraXActivity.this,
                        "Échec de la capture haute résolution",
                        Toast.LENGTH_SHORT
                    ).show();
                    resetCaptureState();
                }
            }
        );
    }

    private byte[] normalizeOrientationAndStripExif(byte[] rawJpeg, int rotationDegrees) {
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
            Bitmap decoded = BitmapFactory.decodeByteArray(rawJpeg, 0, rawJpeg.length, opts);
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
            oriented.compress(Bitmap.CompressFormat.JPEG, 95, baos);
            oriented.recycle();
            return baos.toByteArray();
        } catch (OutOfMemoryError | Exception e) {
            return rawJpeg;
        }
    }

    private void resetCaptureState() {
        isCapturing = false;
        if (shutterBtn != null) shutterBtn.setAlpha(1f);
        if (statusBadge != null) {
            statusBadge.setText("Éloignez à 15–25 cm · Touchez pour faire le point");
        }
    }
}
