"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Crop, RotateCcw, Upload, X, ZoomIn, ZoomOut } from "lucide-react";
import type { ShopBrandingMediaKind } from "@/lib/shops/types";
import {
  MAX_BRAND_MEDIA_BYTES,
  normalizeDeclaredBrandImageMimeType,
} from "@/lib/shops/media-validation";

interface ImageCropModalProps {
  isOpen: boolean;
  kind: ShopBrandingMediaKind;
  sourceFile: File | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
}

const CROP_SPECS: Record<
  ShopBrandingMediaKind,
  {
    title: string;
    subtitle: string;
    aspect: number;
    aspectCss: string;
    outputWidth: number;
    outputHeight: number;
    maxFrameWidth: number;
  }
> = {
  logo: {
    title: "Crop Showroom Logo (1:1)",
    subtitle: "Square framing for showroom avatars and brand badges · Exported at 512 × 512 px.",
    aspect: 1,
    aspectCss: "1 / 1",
    outputWidth: 512,
    outputHeight: 512,
    maxFrameWidth: 300,
  },
  banner: {
    title: "Crop Storefront Hero Banner (5:2)",
    subtitle: "Widescreen showroom cover framing · Exported at 1500 × 600 px.",
    aspect: 2.5,
    aspectCss: "5 / 2",
    outputWidth: 1500,
    outputHeight: 600,
    maxFrameWidth: 560,
  },
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function ImageCropModal({
  isOpen,
  kind,
  sourceFile,
  busy = false,
  onCancel,
  onConfirm,
}: ImageCropModalProps) {
  const spec = CROP_SPECS[kind];
  const frameRef = useRef<HTMLDivElement>(null);
  const imgElementRef = useRef<HTMLImageElement | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number }>({
    width: spec.maxFrameWidth,
    height: Math.round(spec.maxFrameWidth / spec.aspect),
  });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; startPanX: number; startPanY: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  // Track frame dimensions accurately across responsive breakpoints
  useEffect(() => {
    if (!isOpen) return;
    const node = frameRef.current;
    if (!node) return;

    const measure = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setFrameSize({ width: rect.width, height: rect.height });
      }
    };

    measure();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => measure());
      ro.observe(node);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [isOpen, kind]);

  // Decode selected File cleanly via object URL
  useEffect(() => {
    if (!isOpen || !sourceFile) {
      setPreviewUrl(null);
      setNaturalSize(null);
      setLoadError(null);
      imgElementRef.current = null;
      return;
    }

    const objectUrl = URL.createObjectURL(sourceFile);
    setPreviewUrl(objectUrl);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setLoadError(null);

    const img = new window.Image();
    img.onload = () => {
      imgElementRef.current = img;
      setNaturalSize({
        width: img.naturalWidth || 1,
        height: img.naturalHeight || 1,
      });
    };
    img.onerror = () => {
      imgElementRef.current = null;
      setNaturalSize(null);
      setLoadError("Unable to decode this image file. Select an authentic JPEG, PNG, or WebP file.");
    };
    img.src = objectUrl;

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [isOpen, sourceFile, kind]);

  if (!isOpen || !sourceFile) {
    return null;
  }

  const baseScale =
    naturalSize && frameSize.width > 0 && frameSize.height > 0
      ? Math.max(frameSize.width / naturalSize.width, frameSize.height / naturalSize.height)
      : 1;
  const activeScale = baseScale * zoom;
  const drawnWidth = naturalSize ? naturalSize.width * activeScale : frameSize.width;
  const drawnHeight = naturalSize ? naturalSize.height * activeScale : frameSize.height;
  const maxPanX = Math.max(0, (drawnWidth - frameSize.width) / 2);
  const maxPanY = Math.max(0, (drawnHeight - frameSize.height) / 2);

  const clampedPanX = clamp(pan.x, -maxPanX, maxPanX);
  const clampedPanY = clamp(pan.y, -maxPanY, maxPanY);
  const imgLeft = (frameSize.width - drawnWidth) / 2 + clampedPanX;
  const imgTop = (frameSize.height - drawnHeight) / 2 + clampedPanY;

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!naturalSize || exporting || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      startPanX: clampedPanX,
      startPanY: clampedPanY,
    };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setPan({
      x: clamp(dragStartRef.current.startPanX + dx, -maxPanX, maxPanX),
      y: clamp(dragStartRef.current.startPanY + dy, -maxPanY, maxPanY),
    });
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
    dragStartRef.current = null;
  }

  async function encodeCanvasToFile(canvas: HTMLCanvasElement): Promise<File | null> {
    const preferredMime =
      sourceFile?.type === "image/png"
        ? "image/png"
        : sourceFile?.type === "image/webp"
        ? "image/webp"
        : "image/jpeg";

    const mimeToExt: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };

    const attempts: Array<{ mime: string; quality?: number }> =
      preferredMime === "image/png"
        ? [
            { mime: "image/png" },
            { mime: "image/webp", quality: 0.9 },
            { mime: "image/jpeg", quality: 0.92 },
          ]
        : preferredMime === "image/webp"
        ? [
            { mime: "image/webp", quality: 0.92 },
            { mime: "image/webp", quality: 0.82 },
            { mime: "image/jpeg", quality: 0.9 },
          ]
        : [
            { mime: "image/jpeg", quality: 0.92 },
            { mime: "image/jpeg", quality: 0.84 },
          ];

    for (const attempt of attempts) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), attempt.mime, attempt.quality)
      );
      if (blob && blob.size > 0 && blob.size < MAX_BRAND_MEDIA_BYTES) {
        const resolvedMime = normalizeDeclaredBrandImageMimeType(blob.type) || attempt.mime;
        const resolvedExt = mimeToExt[resolvedMime];
        if (!resolvedExt) continue;
        const cleanBase = (sourceFile?.name || `showroom-${kind}`)
          .replace(/\.[^.]+$/, "")
          .replace(/[^a-zA-Z0-9_-]+/g, "-")
          .slice(0, 40);
        return new File([blob], `${cleanBase || kind}-cropped.${resolvedExt}`, {
          type: resolvedMime,
        });
      }
    }
    return null;
  }

  async function handleConfirmCrop() {
    const img = imgElementRef.current;
    if (!img || !naturalSize || frameSize.width <= 0) return;

    setExporting(true);
    setLoadError(null);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = spec.outputWidth;
      canvas.height = spec.outputHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        setLoadError("Canvas rendering context unavailable in this browser.");
        setExporting(false);
        return;
      }

      if (sourceFile?.type === "image/jpeg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      const scaleFactor = spec.outputWidth / frameSize.width;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        img,
        imgLeft * scaleFactor,
        imgTop * scaleFactor,
        drawnWidth * scaleFactor,
        drawnHeight * scaleFactor
      );

      const croppedFile = await encodeCanvasToFile(canvas);
      if (!croppedFile) {
        setLoadError("Cropped output exceeds the strictly below 5 MB limit. Try zooming or using JPEG.");
        setExporting(false);
        return;
      }

      await onConfirm(croppedFile);
    } catch {
      setLoadError("Failed to prepare cropped branding image.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !exporting && !busy) {
          onCancel();
        }
      }}
    >
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="branding-crop-title"
        style={{ width: "min(660px, 100%)" }}
      >
        <div className="modal-header">
          <div>
            <div className="hero-eyebrow" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Crop size={12} /> Interactive Branding Frame
            </div>
            <h2 id="branding-crop-title">{spec.title}</h2>
            <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{spec.subtitle}</p>
          </div>
          <button
            type="button"
            className="modal-close"
            disabled={exporting || busy}
            onClick={onCancel}
            aria-label="Close crop dialog"
          >
            <X size={17} />
          </button>
        </div>

        {loadError && (
          <div
            style={{
              background: "var(--red-soft)",
              border: "1px solid var(--red)",
              color: "var(--red)",
              borderRadius: "var(--radius)",
              padding: "10px 12px",
              fontSize: 12.5,
              marginBottom: 14,
            }}
          >
            {loadError}
          </div>
        )}

        {/* Crop Viewport */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 14,
            background: "var(--paper-2)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius)",
            padding: 18,
          }}
        >
          <div
            ref={frameRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              width: "100%",
              maxWidth: spec.maxFrameWidth,
              aspectRatio: spec.aspectCss,
              position: "relative",
              overflow: "hidden",
              borderRadius: kind === "logo" ? 12 : 10,
              border: "2px solid var(--gold)",
              background: "#1c1917",
              cursor: naturalSize ? (dragging ? "grabbing" : "grab") : "default",
              touchAction: "none",
              userSelect: "none",
              boxShadow: "var(--shadow)",
            }}
          >
            {previewUrl && naturalSize && (
              <img
                src={previewUrl}
                alt="Showroom crop preview"
                draggable={false}
                style={{
                  position: "absolute",
                  left: imgLeft,
                  top: imgTop,
                  width: drawnWidth,
                  height: drawnHeight,
                  maxWidth: "none",
                  pointerEvents: "none",
                }}
              />
            )}

            {/* Rule-of-thirds visual frame guide */}
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                border: "1px solid rgba(255,255,255,0.22)",
                backgroundImage:
                  "linear-gradient(to right, rgba(255,255,255,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.16) 1px, transparent 1px)",
                backgroundSize: "33.333% 33.333%",
              }}
            />
          </div>

          {/* Zoom + Reset Controls */}
          <div
            style={{
              width: "100%",
              maxWidth: spec.maxFrameWidth,
              display: "flex",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <ZoomOut size={15} color="var(--muted)" />
            <input
              aria-label="Zoom branding crop"
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={zoom}
              disabled={!naturalSize || exporting || busy}
              onChange={(e) => setZoom(Number(e.target.value))}
              style={{ flex: 1, minWidth: 140, accentColor: "var(--gold)" }}
            />
            <ZoomIn size={15} color="var(--muted)" />
            <span style={{ fontSize: 11.5, fontWeight: 700, minWidth: 42, textAlign: "right" }}>
              {zoom.toFixed(2)}×
            </span>
            <button
              type="button"
              className="button button--light button--sm"
              disabled={!naturalSize || exporting || busy}
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              <RotateCcw size={12} /> Center
            </button>
          </div>

          <p style={{ fontSize: 11.5, color: "var(--muted)", margin: 0, textAlign: "center" }}>
            Drag the image to position your focal area. Cropped asset uploads publicly to{" "}
            <code>public-jewellery-media</code> after validation.
          </p>
        </div>

        <div className="form-actions">
          <button
            type="button"
            className="button button--quiet"
            disabled={exporting || busy}
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="button button--gold"
            disabled={!naturalSize || exporting || busy}
            onClick={() => void handleConfirmCrop()}
          >
            {exporting || busy ? (
              <>
                <Upload size={14} /> Uploading Cropped Asset...
              </>
            ) : (
              <>
                <Check size={14} /> Apply Crop &amp; Upload
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
