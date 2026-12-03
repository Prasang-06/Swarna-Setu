import Script from "next/script";
import { getGaMeasurementId } from "@/lib/seo/config";

interface GoogleAnalyticsProps {
  measurementId?: string | null;
}

/**
 * Renders Google Analytics 4 scripts strictly when a valid `NEXT_PUBLIC_GA_MEASUREMENT_ID`
 * is configured. Emits nothing in unconfigured/local environments.
 */
export function GoogleAnalytics({ measurementId }: GoogleAnalyticsProps) {
  const resolvedId = getGaMeasurementId(
    measurementId !== undefined
      ? measurementId
      : process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID
  );

  if (!resolvedId) {
    return null;
  }

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(resolvedId)}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${resolvedId}');
        `}
      </Script>
    </>
  );
}

