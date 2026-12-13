import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const extDir = path.join(root, 'extension');
const distDir = path.join(root, 'dist');
fs.mkdirSync(distDir, { recursive: true });

const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const zipName = `ipcrazy-proxy-v${manifest.version}.zip`;
const zipPath = path.join(distDir, zipName);

if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

// Use Python zipfile for deterministic cross-platform POSIX zip paths (Chrome Web Store requirement)
const pyScript = `
import os, zipfile, sys
ext_dir, zip_path = sys.argv[1], sys.argv[2]
count = 0
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root_dir, dirs, files in os.walk(ext_dir):
        dirs.sort()
        for f in sorted(files):
            if f.startswith('.') or f.endswith('.map'):
                continue
            full = os.path.join(root_dir, f)
            arc = os.path.relpath(full, ext_dir).replace(os.sep, '/')
            zf.write(full, arc)
            count += 1
size = os.path.getsize(zip_path)
print(f"PACKED {zip_path} ({count} files, {size} bytes / {size/1024:.1f} KiB)")
`;

execFileSync('python', ['-c', pyScript, extDir, zipPath], { stdio: 'inherit' });
