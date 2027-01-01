import assert from 'node:assert/strict';
import test from 'node:test';
import { passwordChangeError } from '../src/lib/password-policy.mjs';

test('requires the current password and a new password of at least four characters', () => {
  assert.match(passwordChangeError('', '4826', '4826'), /atual/);
  assert.match(passwordChangeError('4826', '123', '123'), /4 caracteres/);
});

test('rejects oversized, repeated, or mismatched values', () => {
  assert.match(passwordChangeError('4826', 'a'.repeat(257), 'a'.repeat(257)), /256/);
  assert.match(passwordChangeError('4826', '4826', '4826'), /diferente/);
  assert.match(passwordChangeError('4826', 'novo1', 'novo2'), /não conferem/);
});

test('accepts a simple four-digit PIN and longer passwords', () => {
  assert.equal(passwordChangeError('4826', '5678', '5678'), null);
  assert.equal(passwordChangeError('senha atual', 'uma senha diferente', 'uma senha diferente'), null);
});
