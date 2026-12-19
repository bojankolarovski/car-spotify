import test from 'node:test';
import assert from 'node:assert/strict';
import { generateVerifier, challengeFromVerifier, randomState } from '../public/js/pkce.js';

test('verifier is 64 url-safe chars', () => {
  const v = generateVerifier();
  assert.equal(v.length, 64);
  assert.match(v, /^[A-Za-z0-9\-._~]+$/);
  assert.notEqual(v, generateVerifier());
});

test('challenge matches RFC 7636 appendix B', async () => {
  assert.equal(
    await challengeFromVerifier('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
  );
});

test('state is random', () => {
  assert.notEqual(randomState(), randomState());
});
