// Guards against shipping an offline build that's missing a file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;

function filesUnder(dir) {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name);
    return statSync(join(root, path)).isDirectory() ? filesUnder(path) : [path];
  });
}

test('service worker precaches exactly the app files', () => {
  const sw = readFileSync(join(root, 'sw.js'), 'utf8');
  const list = sw.match(/const ASSETS = \[([\s\S]*?)\];/)[1];
  const assets = [...list.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean).sort();

  const onDisk = ['index.html', 'manifest.webmanifest', ...['css', 'js', 'icons'].flatMap(filesUnder)]
    .map((p) => relative(root, join(root, p)))
    .sort();

  assert.deepEqual(assets, onDisk);
});

test('manifest icons exist', () => {
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
  for (const icon of manifest.icons) statSync(join(root, icon.src));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './'); // relative, so it works under a GitHub Pages sub-path
});
