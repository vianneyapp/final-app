const Stripe = require('stripe');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2026-02-25.clover',
});

const ZERO_DECIMAL_CURRENCIES = new Set([
  'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg',
  'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf'
]);
const STRIPE_PAYMENT_CURRENCY = 'eur';

function normalizeCurrency(value = 'eur') {
  return String(value || 'eur').trim().toLowerCase();
}

function parseAmount(value) {
  if (typeof value === 'number') return value;
  return Number(String(value || '').trim().replace(/\s+/g, '').replace(',', '.'));
}

function amountToMinorUnit(amount, currency) {
  if (!Number.isFinite(amount)) return 0;
  return ZERO_DECIMAL_CURRENCIES.has(currency)
    ? Math.round(amount)
    : Math.round(amount * 100);
}

function formatAmountLabel(amount, currency) {
  if (!Number.isFinite(amount)) return '';
  const integerAmount = ZERO_DECIMAL_CURRENCIES.has(String(currency || '').toLowerCase())
    ? Math.round(amount)
    : Math.round(amount);
  try {
    return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(integerAmount)} ${String(currency || 'eur').toUpperCase()}`;
  } catch (error) {
    return `${integerAmount} ${String(currency || 'eur').toUpperCase()}`;
  }
}

function formatPropertyTitle(lot, propertyType) {
  const safeLot = String(lot || '').trim();
  const safeType = String(propertyType || '').trim();
  if (safeLot && safeType) return `Appartement n ${safeLot} - ${safeType}`;
  if (safeLot) return `Appartement n ${safeLot}`;
  return safeType || 'Pre-reservation Atlantis';
}

function formatSurfaceLabel(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  return /m/i.test(raw) ? raw : `${raw} m²`;
}

function formatFloorLabel(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/[a-z]/i.test(raw)) return raw;
  const numeric = parseInt(raw, 10);
  if (!Number.isFinite(numeric)) return raw;
  return `${numeric}eme`;
}

function formatPriceLabel(value) {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return '';
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(numeric))} EUR`;
}

function formatAmountSecondaryLabel(amount, currency) {
  const normalizedCurrency = String(currency || '').trim().toLowerCase();
  if (normalizedCurrency === 'eur' && Math.round(amount) === 1500) {
    return 'soit 1 000 000 FCFA';
  }
  if (normalizedCurrency === 'xof' && Math.round(amount) === 1000000) {
    return 'soit 1 500 EUR';
  }
  return '';
}

function toMetadataValue(value, maxLength = 500) {
  const normalized = String(value ?? '').trim();
  if (!normalized) return '';
  return normalized.slice(0, maxLength);
}

function getBuyerFirstName(value = '') {
  return String(value || '').trim().split(/\s+/)[0] || '';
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
    return { statusCode: 405, body: 'Method not allowed' };
  }

  try {
    const {
      amount,
      currency,
      investorEmail,
      investorName,
      description,
      investorId,
      lot,
      residenceLabel,
      locationLabel,
      propertyType,
      surfaceLabel,
      floorLabel,
      propertyPrice,
      parkingLabel,
      propertyImageUrl,
    } = JSON.parse(event.body || '{}');

    const requestedCurrency = normalizeCurrency(currency);
    if (requestedCurrency && requestedCurrency !== STRIPE_PAYMENT_CURRENCY) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: 'Le paiement Stripe est disponible uniquement en EUR.' }),
      };
    }

    const normalizedCurrency = STRIPE_PAYMENT_CURRENCY;
    const normalizedAmount = parseAmount(amount);
    const unitAmount = amountToMinorUnit(normalizedAmount, normalizedCurrency);
    const minimumAmount = 100;

    if (!unitAmount || unitAmount < minimumAmount) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: 'Montant minimum : 1 EUR.' }),
      };
    }

    const metadata = {
      source: 'admin_payment_link',
      investor_id: toMetadataValue(investorId),
      investor_email: toMetadataValue(investorEmail),
      investor_name: toMetadataValue(investorName),
      buyer_first_name: toMetadataValue(getBuyerFirstName(investorName), 120),
      lot: toMetadataValue(lot, 120),
      residence_label: toMetadataValue(residenceLabel, 160),
      location_label: toMetadataValue(locationLabel, 160),
      property_type: toMetadataValue(propertyType, 160),
      surface_label: toMetadataValue(formatSurfaceLabel(surfaceLabel), 120),
      floor_label: toMetadataValue(formatFloorLabel(floorLabel), 120),
      property_price: toMetadataValue(Number(propertyPrice || 0) || 0),
      parking_label: toMetadataValue(parkingLabel, 160),
      property_image_url: toMetadataValue(propertyImageUrl, 500),
      description_public: toMetadataValue(description, 160),
      amount_major: toMetadataValue(normalizedAmount),
      amount_label: toMetadataValue(formatAmountLabel(normalizedAmount, normalizedCurrency), 120),
      amount_secondary: toMetadataValue(formatAmountSecondaryLabel(normalizedAmount, normalizedCurrency), 160),
      currency_label: toMetadataValue(normalizedCurrency.toUpperCase(), 12),
      property_title: toMetadataValue(formatPropertyTitle(lot, propertyType), 160),
    };

    const paymentLink = await stripe.paymentLinks.create({
      line_items: [{
        price_data: {
          currency: normalizedCurrency,
          unit_amount: unitAmount,
          product_data: {
            name: description || 'Paiement Dune Signature',
            description: investorName ? `Investisseur : ${investorName}` : undefined,
          },
        },
        quantity: 1,
      }],
      metadata,
      payment_intent_data: {
        metadata,
      },
    });

    const publicOrigin = resolvePublicOrigin(event);
    const shareUrl = `${publicOrigin}/paiement/${encodeURIComponent(paymentLink.id)}`;

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: paymentLink.id,
        url: shareUrl,
        shareUrl,
        stripeUrl: paymentLink.url,
      }),
    };
  } catch (error) {
    return {
      statusCode: 500,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: error.message || 'Erreur lors de la création du lien Stripe.',
      }),
    };
  }
};
