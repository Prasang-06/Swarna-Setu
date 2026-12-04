"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { PLACEHOLDER_JEWELLERY_IMAGE } from "@/lib/catalogue/formatters";

interface JewelleryImageProps {
  src: string;
  alt: string;
  priority?: boolean;
  sizes?: string;
  className?: string;
  width?: number;
  height?: number;
  fill?: boolean;
  style?: React.CSSProperties;
}

const OPTIMIZABLE_HOSTS = new Set(["images.unsplash.com", "127.0.0.1", "localhost"]);
const DEAD_IMAGE_PREFIX = "https://images.unsplash.com/photo-1611591475871-34a946dfbfa2";
const REPLACEMENT_IMAGE =
  "https://images.unsplash.com/photo-1611591437281-460bfbe1220a?auto=format&fit=crop&w=900&q=80";

function normalizeJewellerySrc(src: string | undefined): string {
  if (!src) return PLACEHOLDER_JEWELLERY_IMAGE;
  if (src.startsWith(DEAD_IMAGE_PREFIX)) return REPLACEMENT_IMAGE;
  return src;
}

function canUseNextOptimizer(src: string): boolean {
  if (src.startsWith("/")) {
    return !src.startsWith("/api/media/");
  }
  try {
    const parsed = new URL(src);
    if (OPTIMIZABLE_HOSTS.has(parsed.hostname)) {
      return true;
    }
    return parsed.hostname.endsWith(".supabase.co");
  } catch {
    return false;
  }
}

/**
 * Responsive, CLS-safe image renderer using `next/image` (WebP/AVIF & `sizes` srcset)
 * for local static & allowed remote CDN assets, with automatic fallback for dynamic `/api/media/*` routes.
 */
export function JewelleryImage({
  src,
  alt,
  priority = false,
  sizes = "(max-width: 580px) 50vw, (max-width: 1080px) 33vw, 25vw",
  className,
  width = 800,
  height = 800,
  fill = false,
  style,
}: JewelleryImageProps) {
  const [imgSrc, setImgSrc] = useState(() => normalizeJewellerySrc(src));
  useEffect(() => {
    setImgSrc(normalizeJewellerySrc(src));
  }, [src]);
  const optimizable = canUseNextOptimizer(imgSrc);

  if (fill) {
    return (
      <Image
        src={imgSrc}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        unoptimized={!optimizable}
        className={className}
        style={{ objectFit: "cover", ...style }}
        onError={() => {
          if (imgSrc !== PLACEHOLDER_JEWELLERY_IMAGE) {
            setImgSrc(PLACEHOLDER_JEWELLERY_IMAGE);
          }
        }}
      />
    );
  }

  return (
    <Image
      src={imgSrc}
      alt={alt}
      width={width}
      height={height}
      sizes={sizes}
      priority={priority}
      unoptimized={!optimizable}
      className={className}
      style={style}
      onError={() => {
        if (imgSrc !== PLACEHOLDER_JEWELLERY_IMAGE) {
          setImgSrc(PLACEHOLDER_JEWELLERY_IMAGE);
        }
      }}
    />
  );
}
