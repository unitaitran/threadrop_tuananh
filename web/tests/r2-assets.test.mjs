import assert from 'node:assert/strict';
import test from 'node:test';

import { assetPublicUrl, LOGO_URL, MASCOT_URL } from '../src/lib/r2Assets.mjs';

test('static brand assets resolve to the R2 public URL', () => {
  assert.match(LOGO_URL, /^https:\/\/[^/]+\/site\/threadrop_logo\.png$/);
  assert.match(MASCOT_URL, /^https:\/\/[^/]+\/site\/threadrop_mascot_AI\.png$/);
  assert.equal(assetPublicUrl('/site/threadrop_logo.png'), LOGO_URL);
});
