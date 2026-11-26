import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const srcDir = path.join(root, 'app', 'static');
const destDir = path.join(root, 'www');

fs.rmSync(destDir, { recursive: true, force: true });
fs.mkdirSync(destDir, { recursive: true });

function copyDir(src, dst) {
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true });
      copyDir(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

copyDir(srcDir, destDir);

// Rewrite /static/... paths in www/index.html to relative ./ paths for Capacitor local WebView origin
const indexHtmlPath = path.join(destDir, 'index.html');
let html = fs.readFileSync(indexHtmlPath, 'utf8');
html = html.replace(/(['"])\/static\//g, '$1./');
fs.writeFileSync(indexHtmlPath, html, 'utf8');

console.log('Synced app/static -> www/ for Capacitor bundle.');
