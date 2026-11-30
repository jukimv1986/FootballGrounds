// Generates public/data/manifest.json: a list of every asset file under public/data.
// The original engine enumerated directories at runtime (DirectoryParser); browsers
// cannot, so the game reads this manifest instead.
//
// Each file also gets a short content hash. The game appends it to the file's URL
// (`?v=<hash>`), so a browser never mixes cached files of an older version with a newer one,
// and `version` (a hash over everything) lets a running page notice that the game was updated.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const root = new URL('../public/data', import.meta.url).pathname;
const files = [];
function walk(dir) {
  for (const entry of readdirSync(dir).sort()) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else files.push(relative(root, full).split(sep).join('/'));
  }
}
walk(root);
const out = files.filter((f) => f !== 'manifest.json');
const hashes = out.map((f) => createHash('sha256').update(readFileSync(join(root, f))).digest('hex').substring(0, 10));
const version = createHash('sha256').update(out.map((f, i) => `${f}:${hashes[i]}`).join('\n')).digest('hex').substring(0, 12);
writeFileSync(join(root, 'manifest.json'), JSON.stringify({ version, files: out, hashes }, null, 0) + '\n');
console.log(`manifest: ${out.length} files, version ${version}`);
