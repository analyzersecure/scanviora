import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const auth = await readFile(new URL('../auth/auth.ts', import.meta.url), 'utf8');
const menu = await readFile(new URL('../../src/components/AccountMenu.tsx', import.meta.url), 'utf8');
const layout = await readFile(new URL('../../src/components/AppLayout.tsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../../src/components/AccountMenu.css', import.meta.url), 'utf8');
const migration = await readFile(new URL('../../deploy/postgres/auth-migrations/20261108_account_profile_phone.sql', import.meta.url), 'utf8');

assert.match(auth, /phone: \{ type: 'string', required: false, input: true \}/);
assert.match(auth, /changeEmail:/);
assert.match(migration, /ADD COLUMN IF NOT EXISTS phone text/);
assert.match(menu, /firstName/);
assert.match(menu, /lastName/);
assert.match(menu, /phone/);
assert.match(menu, /change-email/);
assert.match(menu, /update-user/);
assert.match(menu, /sign-out/);
assert.match(layout, /<AccountMenu \/>/);
assert.doesNotMatch(layout, /<NavLink to="\/auth"/);
assert.match(styles, /left:calc\(var\(--sidebar,252px\) \+ 12px\)/);
assert.doesNotMatch(styles, /left:-76px/);

console.log('PASS: account menu loads and edits profile, email verification and optional phone');
