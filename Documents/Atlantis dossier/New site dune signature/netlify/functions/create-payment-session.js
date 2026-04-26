const Stripe = require('stripe');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2026-02-25.clover',
});

const STRIPE_CHECKOUT_CURRENCY = 'eur';

function isValidPaymentLinkId(value = '') {
  return /^plink_[A-Za-z0-9_]+$/.test(String(value || '').trim());
}

function getMetadataValue(metadata = {}, key, fallback = '') {
  const value = metadata?.[key];
  return value === undefined || value === null || value === '' ? fallback : value;
}

function parseAmount(value) {
  if (typeof value === 'number') return value;
  return Number(String(value || '').trim().replace(/\s+/g, '').replace(',', '.'));
}

function toMinorUnits(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  return Math.round(amount * 100);
}

function resolvePublicOrigin(event) {
  const configuredOrigin = String(
    process.env.PUBLIC_APP_URL
    || process.env.APP_BASE_URL
    || ''
  ).trim();

  if (configuredOrigin) {
    return configuredOrigin.replace(/\/+$/, '');
  }

  const originHeader = String(event.headers.origin || '').trim();
  if (originHeader) {
    try {
      const parsedOrigin = new URL(originHeader).origin;
      if (/https:\/\/([a-z0-9-]+\.)?dunesignature\.com$/i.test(parsedOrigin)) {
        return 'https://dunesignature.com';
      }
      return parsedOrigin;
    } catch (error) {}
  }

  const forwardedHost = String(event.headers['x-forwarded-host'] || event.headers.host || 'app.dunesignature.com').trim();
  const forwardedProto = String(event.headers['x-forwarded-proto'] || 'https').trim() || 'https';
  const host = forwardedHost === 'admin.dunesignature.com' ? 'app.dunesignature.com' : forwardedHost;
  if (/dunesignature\.com$/i.test(host)) {
    return 'https://dunesignature.com';
  }
  return `${forwardedProto}://${host}`.replace(/\/+$/, '');
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  }

  try {
    const id = String(JSON.parse(event.body || '{}')?.id || '').trim();
    if (!isValidPaymentLinkId(id)) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Identifiant de paiement invalide.' }),
      };
    }

    const paymentLink = await stripe.paymentLinks.retrieve(id);
    const metadata = paymentLink?.metadata || {};

    if (metadata.source !== 'admin_payment_link') {
      return {
        statusCode: 404,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Lien de paiement introuvable.' }),
      };
    }

    const amountMajor = parseAmount(getMetadataValue(metadata, 'amount_major'));
    const unitAmount = toMinorUnits(amountMajor);

    if (!unitAmount || unitAmount < 100) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Montant invalide pour cette session de paiement.' }),
      };
    }

    const publicOrigin = resolvePublicOrigin(event);
    const successUrl = `${publicOrigin}/paiement/${encodeURIComponent(id)}?status=success`;
    const cancelUrl = `${publicOrigin}/paiement/${encodeURIComponent(id)}`;

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      adaptive_pricing: {
        enabled: false,
      },
      customer_email: getMetadataValue(metadata, 'investor_email') || undefined,
      line_items: [{
        price_data: {
          currency: STRIPE_CHECKOUT_CURRENCY,
          unit_amount: unitAmount,
          product_data: {
            name: getMetadataValue(metadata, 'description_public', 'Paiement Dune Signature'),
            description: getMetadataValue(metadata, 'investor_name')
              ? `Investisseur : ${getMetadataValue(metadata, 'investor_name')}`
              : undefined,
          },
        },
        quantity: 1,
      }],
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: {
        ...metadata,
        source: 'admin_payment_page_checkout',
        payment_link_id: id,
      },
    });

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: session.url }),
    };
  } catch (error) {
    const statusCode = error?.statusCode === 404 ? 404 : 500;
    return {
      statusCode,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: statusCode === 404
          ? 'Lien de paiement introuvable.'
          : (error.message || 'Erreur lors de la création de la session Stripe.'),
      }),
    };
  }
};
