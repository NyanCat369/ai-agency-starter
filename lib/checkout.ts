// Stripe checkout stays off until NEXT_PUBLIC_ENABLE_CHECKOUT=true. It is read by
// both the landing page (inlined at build time, so a rebuild is needed after
// changing it) and /api/checkout, so the form and the endpoint switch together.
export function checkoutEnabled(value: string | undefined = process.env.NEXT_PUBLIC_ENABLE_CHECKOUT): boolean {
  return value?.trim().toLowerCase() === "true";
}
