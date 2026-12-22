import assert from 'node:assert/strict';
import { parseSmtpTransportUrl } from '../auth/smtpTransport.ts';

assert.deepEqual(
  parseSmtpTransportUrl('smtps://scanner%40example.test:app%20password@smtp.example.test:465'),
  {
    host: 'smtp.example.test',
    port: 465,
    secure: true,
    auth: { user: 'scanner@example.test', pass: 'app password' },
  },
);

assert.deepEqual(
  parseSmtpTransportUrl('smtps://scanner@example.test:app password@smtp.example.test:465'),
  {
    host: 'smtp.example.test',
    port: 465,
    secure: true,
    auth: { user: 'scanner@example.test', pass: 'app password' },
  },
);

assert.deepEqual(
  parseSmtpTransportUrl('smtp://login:secret@127.0.0.1:1025'),
  {
    host: '127.0.0.1',
    port: 1025,
    secure: false,
    auth: { user: 'login', pass: 'secret' },
  },
);

assert.throws(() => parseSmtpTransportUrl('https://smtp.example.test:465'));
assert.throws(() => parseSmtpTransportUrl('smtps://smtp.example.test:465'));

console.log('PASS: SMTP URL parser accepts encoded and pasted test credentials');

