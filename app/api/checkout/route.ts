import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";
import { checkoutEnabled } from "@/lib/checkout";
import { isRestrictedDeployment } from "@/lib/deployment-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Amounts in cents. Used only when STRIPE_PRICE_SETUP / STRIPE_PRICE_RETAINER
// are not set; configuring real Price IDs keeps the Stripe catalog tidy.
const SETUP_FEE_CENTS = 100000;
const RETAINER_CENTS = 20000;

function lineItems(): Stripe.Checkout.SessionCreateParams.LineItem[] {
  const setupPrice = process.env.STRIPE_PRICE_SETUP;
  const retainerPrice = process.env.STRIPE_PRICE_RETAINER;
  return [
    setupPrice
      ? { price: setupPrice, quantity: 1 }
      : {
          price_data: {
            currency: "eur",
            unit_amount: SETUP_FEE_CENTS,
            product_data: { name: "JKM Growth — AI Lead System setup" },
          },
          quantity: 1,
        },
    retainerPrice
      ? { price: retainerPrice, quantity: 1 }
      : {
          price_data: {
            currency: "eur",
            unit_amount: RETAINER_CENTS,
            recurring: { interval: "month" },
            product_data: { name: "JKM Growth — monthly retainer" },
          },
          quantity: 1,
        },
  ];
}

// Plain form POST from the landing page: one-time setup fee is billed on the
// first invoice of the monthly subscription, then we 303 to Stripe Checkout.
export async function POST(req: NextRequest) {
  // Vercel previews never create Stripe sessions, even with checkout enabled
  // and live keys configured (see lib/deployment-guard.ts).
  if (isRestrictedDeployment() || !checkoutEnabled()) return new NextResponse(null, { status: 404 });

  const secret = process.env.STRIPE_SECRET_KEY;
  const origin = req.nextUrl.origin;
  if (!secret) {
    console.error("STRIPE_SECRET_KEY is not set");
    return NextResponse.redirect(`${origin}/?checkout=error#pricing`, 303);
  }

  const form = await req.formData().catch(() => null);
  const lang = form?.get("lang") === "en" ? "en" : "sl";

  try {
    const stripe = new Stripe(secret);
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: lineItems(),
      locale: lang,
      allow_promotion_codes: true,
      billing_address_collection: "required",
      tax_id_collection: { enabled: true },
      success_url: `${origin}/?checkout=success#pricing`,
      cancel_url: `${origin}/?checkout=cancelled#pricing`,
    });
    if (!session.url) throw new Error("Checkout session has no URL");
    return NextResponse.redirect(session.url, 303);
  } catch (err) {
    console.error("stripe checkout failed", err);
    return NextResponse.redirect(`${origin}/?checkout=error#pricing`, 303);
  }
}
