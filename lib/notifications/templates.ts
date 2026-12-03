import { resolvePublicBaseUrl } from "./provider";

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface EmailTemplateParams {
  recipientName: string;
  eventType: string;
  title: string;
  safePreview: string;
  targetPath: string;
  actionButtonText?: string;
  additionalDetails?: Record<string, string>;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Renders an AURIVON-branded transactional HTML and plain-text email.
 * Adheres strictly to the AURIVON design tokens (#FAF8F5, #B38738, #722631).
 * Never exposes PII, raw passwords, or internal payment credentials.
 */
export function renderMarketplaceEmail(params: EmailTemplateParams): RenderedEmail {
  const baseUrl = resolvePublicBaseUrl();
  const rawPath = params.targetPath.startsWith("/") ? params.targetPath : `/${params.targetPath}`;
  const actionUrl = `${baseUrl}${rawPath}`;
  const preferencesUrl = `${baseUrl}/account`;

  const safeName = escapeHtml(params.recipientName || "AURIVON Member");
  const safeTitle = escapeHtml(params.title);
  const safePreview = escapeHtml(params.safePreview);
  const buttonText = escapeHtml(params.actionButtonText || "View on AURIVON");

  let detailsHtml = "";
  let detailsText = "";

  if (params.additionalDetails && Object.keys(params.additionalDetails).length > 0) {
    const rows = Object.entries(params.additionalDetails)
      .map(
        ([k, v]) => `
        <tr>
          <td style="padding:6px 12px;font-size:13px;color:#70695E;border-bottom:1px solid #E7DFD5;font-weight:600;">${escapeHtml(
            k
          )}</td>
          <td style="padding:6px 12px;font-size:13px;color:#1C1917;border-bottom:1px solid #E7DFD5;">${escapeHtml(
            v
          )}</td>
        </tr>`
      )
      .join("");

    detailsHtml = `
      <table style="width:100%;border-collapse:collapse;margin:16px 0;background:#FFFFFF;border:1px solid #E7DFD5;border-radius:6px;overflow:hidden;">
        <tbody>${rows}</tbody>
      </table>`;

    detailsText =
      "\n" +
      Object.entries(params.additionalDetails)
        .map(([k, v]) => `• ${k}: ${v}`)
        .join("\n") +
      "\n";
  }

  const subject = `AURIVON: ${params.title}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#FAF8F5;font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1C1917;line-height:1.6;">
  <div style="max-width:600px;margin:32px auto;background:#FFFFFF;border:1px solid #E7DFD5;border-radius:10px;overflow:hidden;box-shadow:0 4px 12px rgba(0,0,0,0.03);">
    
    <!-- Header -->
    <div style="background-color:#722631;padding:24px 32px;text-align:center;border-bottom:3px solid #B38738;">
      <h1 style="margin:0;font-family:'Cinzel',Cormorant,Georgia,serif;font-size:22px;letter-spacing:0.18em;color:#FAF8F5;text-transform:uppercase;font-weight:700;">
        AURIVON
      </h1>
      <p style="margin:4px 0 0;font-size:11px;color:#E7DFD5;letter-spacing:0.12em;text-transform:uppercase;">
        Fine Jewellery Discovery & Marketplace
      </p>
    </div>

    <!-- Body Container -->
    <div style="padding:32px;">
      <h2 style="margin:0 0 16px;font-family:'Cormorant Garamond',Georgia,serif;font-size:22px;color:#722631;font-weight:600;">
        ${safeTitle}
      </h2>

      <p style="font-size:15px;color:#1C1917;margin:0 0 16px;">
        Dear ${safeName},
      </p>

      <div style="background-color:#FAF8F5;border-left:4px solid #B38738;padding:14px 18px;margin:16px 0;border-radius:0 6px 6px 0;font-size:14px;color:#1C1917;">
        ${safePreview}
      </div>

      ${detailsHtml}

      <!-- Primary Action CTA -->
      <div style="margin:28px 0;text-align:center;">
        <a href="${actionUrl}" style="display:inline-block;padding:12px 28px;background-color:#B38738;color:#FFFFFF;text-decoration:none;border-radius:6px;font-weight:600;font-size:14px;letter-spacing:0.04em;">
          ${buttonText}
        </a>
      </div>

      <!-- Confidentiality & Security Notice -->
      <div style="background:#FAF8F5;border:1px dashed #E7DFD5;border-radius:6px;padding:12px 16px;margin-top:24px;">
        <p style="margin:0;font-size:12px;color:#70695E;line-height:1.5;">
          <strong>Security Notice:</strong> AURIVON safeguards your transactions. Confidential customer communications, raw custom briefs, and bank-grade payment receipts are never exposed directly in email notifications. Please sign in to your verified account to review full details.
        </p>
      </div>
    </div>

    <!-- Footer -->
    <div style="background-color:#FAF8F5;padding:20px 32px;border-top:1px solid #E7DFD5;text-align:center;font-size:12px;color:#70695E;">
      <p style="margin:0 0 8px;">
        You received this notification regarding your activity on AURIVON.
      </p>
      <p style="margin:0;">
        <a href="${preferencesUrl}" style="color:#B38738;text-decoration:underline;">
          Manage Notification Preferences
        </a>
        &nbsp;|&nbsp;
        <a href="${baseUrl}" style="color:#B38738;text-decoration:underline;">
          Visit Marketplace
        </a>
      </p>
      <p style="margin:12px 0 0;font-size:11px;color:#9E978E;">
        &copy; ${new Date().getFullYear()} AURIVON Marketplace. All rights reserved.
      </p>
    </div>

  </div>
</body>
</html>`;

  const text = `AURIVON MARKETPLACE
========================================
${params.title}
========================================

Dear ${params.recipientName || "AURIVON Member"},

${params.safePreview}
${detailsText}
View details online:
${actionUrl}

----------------------------------------
Security Notice:
AURIVON safeguards your transactions. Confidential communications and bank-grade payment receipts are never transmitted in plain text emails. Please sign in to review full details.

Manage your notification preferences:
${preferencesUrl}

(c) ${new Date().getFullYear()} AURIVON Marketplace. All rights reserved.`;

  return {
    subject,
    html,
    text,
  };
}

