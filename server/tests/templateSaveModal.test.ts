import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../../public/contract-template-studio.html', import.meta.url), 'utf8');
const script = await readFile(new URL('../../public/studio-save-modal.js', import.meta.url), 'utf8');
const styles = await readFile(new URL('../../public/studio-save-modal.css', import.meta.url), 'utf8');

assert.match(html, /studio-save-modal\.css\?v=1/);
assert.match(html, /studio-save-modal\.js\?v=1/);
assert.match(html, /await studioAskTemplateName\(currentName\)/);
assert.doesNotMatch(html, /prompt\('.*нового шаблона/);
assert.match(script, /role', 'dialog'/);
assert.match(script, /aria-modal', 'true'/);
assert.match(script, /event\.key === 'Escape'/);
assert.match(script, /event\.key !== 'Tab'/);
assert.match(script, /Введите название длиной не менее 2 символов/);
assert.match(styles, /\.studio-save-dialog/);
assert.match(styles, /prefers-reduced-motion/);

console.log('PASS: Save to My Templates uses an accessible in-app Scanviora modal');
