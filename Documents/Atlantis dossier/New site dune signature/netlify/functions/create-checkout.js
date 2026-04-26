const Stripe = require('stripe');

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
  apiVersion: '2026-02-25.clover',
});
const STRIPE_CHECKOUT_CURRENCY = 'eur';

function normalizeCurrency(value = 'eur') {
  return String(value || 'eur').trim().toLowerCase();
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  try {
    const { amount, currency, investorEmail, investorName, description } = JSON.parse(event.body);
    const requestedCurrency = normalizeCurrency(currency);

    if (requestedCurrency && requestedCurrency !== STRIPE_CHECKOUT_CURRENCY) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: 'Le paiement Stripe par carte est disponible uniquement en EUR.' }),
      };
    }

    if (!amount || amount < 100) {
      return { statusCode: 400, body: JSON.stringify({ error: 'Montant minimum : 1 EUR' }) };
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      mode: 'payment',
      adaptive_pricing: {
        enabled: false,
      },
      customer_email: investorEmail || undefined,
      line_items: [{
        price_data: {
          currency: STRIPE_CHECKOUT_CURRENCY,
          unit_amount: amount,
          product_data: {
            name: description || 'Paiement Dune Signature',
            description: investorName ? `Investisseur : ${investorName}` : undefined,
          },
        },
        quantity: 1,
      }],
      success_url: `https://app.dunesignature.com/investor.html?payment=success`,
      cancel_url: `https://app.dunesignature.com/investor.html?payment=cancel`,
      metadata: {
        investor_name: investorName || '',
        investor_email: investorEmail || '',
        description: description || '',
        currency_label: 'EUR',
      },
    });

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: session.url }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message }),
    };
  }
};
