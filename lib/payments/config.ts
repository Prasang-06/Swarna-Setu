/**
 * Payment gateway readiness & production checkout safety checks (Module 09 + Module 5).
 * Ensures AURIVON never fabricates payment success or accepts real production orders
 * through an unverified payment flow when live payment gateway credentials are missing.
 */

export interface PaymentGatewayPosture {
  configured: boolean;
  isProduction: boolean;
  checkoutBlocked: boolean;
  providerName: string | null;
  blockReason: string | null;
}

export function isLivePaymentGatewayConfigured(): boolean {
  return Boolean(
    process.env.PAYMENT_PROVIDER_KEY?.trim() &&
      process.env.PAYMENT_PROVIDER_SECRET?.trim()
  );
}

export function getPaymentGatewayPosture(): PaymentGatewayPosture {
  const configured = isLivePaymentGatewayConfigured();
  const isProduction = process.env.NODE_ENV === "production";
  const checkoutBlocked = isProduction && !configured;
  const providerName = process.env.PAYMENT_PROVIDER_NAME?.trim() || (configured ? "configured_gateway" : null);

  return {
    configured,
    isProduction,
    checkoutBlocked,
    providerName,
    blockReason: checkoutBlocked
      ? "Online direct checkout is temporarily paused because live payment gateway credentials are not yet configured for this production environment. You may continue using Request Quotation."
      : null,
  };
}
