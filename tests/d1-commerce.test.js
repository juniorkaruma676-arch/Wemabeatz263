import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const commerceUrl = new URL('../functions/api/commerce/[[route]].js', import.meta.url);

test('D1 checkout validates published products, terms, signature and manual payment methods', async () => {
  const source = await readFile(commerceUrl, 'utf8');
  for (const path of [
    '/api/commerce/orders', '/api/commerce/payment-instructions',
    '/api/commerce/admin/orders', '/api/commerce/admin/payment-instructions'
  ]) assert.ok(source.includes(path), 'Missing D1 commerce route ' + path);
  assert.match(source, /JOIN beat_licence_offers/);
  assert.match(source, /l\.is_quote_only=0/);
  assert.match(source, /licence_offer_id/);
  assert.match(source, /payment_verification_status='VERIFIED'/);
  assert.match(source, /buyerName\.toLowerCase\(\) !== signature\.toLowerCase\(\)/);
  assert.match(source, /pending_approval/);
  assert.match(source, /payment-proofs/);
  assert.match(source, /ecocash/);
  assert.match(source, /paypal/);
  assert.match(source, /western_union/);
  assert.match(source, /WMZ-RCP/);
  assert.match(source, /WMZ-LIC/);
  assert.match(source, /Successfully purchased/);
  assert.match(source, /DB\.batch\(statements\)/);
  assert.match(source, /requireD1Admin/);
  assert.doesNotMatch(source, /paynow|pollUrl|integrationKey/i);
});
