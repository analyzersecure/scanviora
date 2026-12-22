// Local development runner shim for Windows environments where uv_os_get_passwd
// fails with ENOMEM. tsx only uses geteuid to derive a per-user temp folder.
if (typeof process.geteuid !== 'function') {
  Object.defineProperty(process, 'geteuid', { value: () => 0, configurable: true });
}

// The release archive intentionally contains no real environment file. Tests
// receive synthetic, non-deployable defaults so they can run in a clean room.
const testContext = process.argv.includes('--test')
  || Boolean(process.env.NODE_TEST_CONTEXT);
if (testContext) {
  process.env.BETTER_AUTH_SECRET ||= 'synthetic-clean-room-secret-'.padEnd(64, 'x');
  process.env.BETTER_AUTH_URL ||= 'http://127.0.0.1:5173';
  process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS ||= 'http://127.0.0.1:5173';
  if (!process.env.DATABASE_URL) {
    process.env.DATABASE_URL = 'postgresql://synthetic:synthetic@127.0.0.1:55432/synthetic';
    process.env.SCANVIORA_TEST_SKIP_DATABASE = '1';
  }
}
