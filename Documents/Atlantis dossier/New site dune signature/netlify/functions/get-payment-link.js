const Stripe = require('stripe');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2026-02-25.clover',
});

function isValidPaymentLinkId(value = '') {
  return /^plink_[A-Za-z0-9_]+$/.test(String(value || '').trim());
}

function getMetadataValue(metadata = {}, key, fallback = '') {
  const value = metadata?.[key];
  return value === undefined || value === null || value === '' ? fallback : value;
}

function parseNumber(value) {
  const parsed = Number(String(value || '').trim().replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'GET') {
    return {
      statusCode: 405,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Method not allowed' }),
    };
  }

  try {
    const id = String(event.queryStringParameters?.id || '').trim();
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

    const payload = {
      buyerName: getMetadataValue(metadata, 'investor_name'),
      buyerFirstName: getMetadataValue(metadata, 'buyer_first_name'),
      lot: getMetadataValue(metadata, 'lot'),
      propertyType: getMetadataValue(metadata, 'property_type'),
      propertyTitle: getMetadataValue(metadata, 'property_title'),
      residenceLabel: getMetadataValue(metadata, 'residence_label', 'Atlantis by Dune'),
      locationLabel: getMetadataValue(metadata, 'location_label', 'Saly, Senegal'),
      surfaceLabel: getMetadataValue(metadata, 'surface_label'),
      floorLabel: getMetadataValue(metadata, 'floor_label'),
      propertyPrice: parseNumber(getMetadataValue(metadata, 'property_price')),
      parkingLabel: getMetadataValue(metadata, 'parking_label', '1 place dediee'),
      propertyImageUrl: getMetadataValue(metadata, 'property_image_url'),
      description: getMetadataValue(metadata, 'description_public', 'Paiement Dune Signature'),
      amount: parseNumber(getMetadataValue(metadata, 'amount_major')),
      amountLabel: getMetadataValue(metadata, 'amount_label'),
      amountSecondaryLabel: getMetadataValue(metadata, 'amount_secondary'),
      currency: getMetadataValue(metadata, 'currency_label', 'EUR'),
      stripeUrl: paymentLink.url,
    };

    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=60',
      },
      body: JSON.stringify({
        id: paymentLink.id,
        active: paymentLink.active !== false,
        payload,
      }),
    };
  } catch (error) {
    const statusCode = error?.statusCode === 404 ? 404 : 500;
    return {
      statusCode,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: statusCode === 404
          ? 'Lien de paiement introuvable.'
          : (error.message || 'Erreur lors de la récupération du lien de paiement.'),
      }),
    };
  }
};
