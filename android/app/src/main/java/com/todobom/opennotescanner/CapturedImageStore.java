package com.todobom.opennotescanner;

import java.util.concurrent.atomic.AtomicReference;

/**
 * Holds the latest high-resolution captured JPEG strictly in RAM during
 * the single-step handoff from NativeCameraXActivity to MainActivity WebView.
 * Zero disk writes, zero MediaStore/Gallery exposure.
 */
final class CapturedImageStore {

    private static final AtomicReference<byte[]> PENDING_JPEG = new AtomicReference<>(null);

    private CapturedImageStore() {}

    static void set(byte[] jpegBytes) {
        PENDING_JPEG.set(jpegBytes);
    }

    static byte[] consume() {
        return PENDING_JPEG.getAndSet(null);
    }

    static void clear() {
        PENDING_JPEG.set(null);
    }
}
