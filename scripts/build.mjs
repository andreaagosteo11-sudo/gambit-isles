// Builds dist/index.html: one self-contained file used by the web, Android and desktop builds.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = f => readFileSync(join(root, f), 'utf8');
const pkg = JSON.parse(read('package.json'));

const FONTS = [
  { file: 'fonts/LilitaOne-Regular.ttf', family: 'Lilita One', weight: '400' },
  { file: 'fonts/Nunito.ttf', family: 'Nunito', weight: '200 1000' },
];
let fontCss = '';
for (const f of FONTS) {
  const p = join(root, f.file);
  if (!existsSync(p)) { console.warn(`! ${f.file} missing — run "npm run fonts". Falling back to system fonts.`); continue; }
  const b64 = readFileSync(p).toString('base64');
  fontCss += `@font-face{font-family:'${f.family}';src:url(data:font/ttf;base64,${b64}) format('truetype');font-weight:${f.weight};font-display:block}\n`;
}

const parts = {
  '/*PLATFORM*/': read('src/platform.js').replace('__VERSION__', pkg.version),
  '/*CORE*/': read('src/core.js'),
  '/*ART*/': read('src/art.js'),
  // the game starts once saved data has been restored from native storage
  '/*APP*/': `Platform.ready().then(function () {\n${read('src/app.js')}\n});`,
  '/*FONTS*/': fontCss,
};
// no bundled fonts (e.g. a quick web build): load them from Google Fonts instead
const webFonts = fontCss ? '' : '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lilita+One&family=Nunito:wght@700;800;900&display=swap">\n';
let html = read('src/shell.html');
for (const [tag, code] of Object.entries(parts)) {
  if (tag !== '/*FONTS*/' && /<\/script/i.test(code)) throw new Error(`${tag} contains </script`);
  if (!html.includes(tag)) throw new Error(`shell.html is missing ${tag}`);
  html = html.replace(tag, () => code);
}
html = html.replace('<style>', () => webFonts + '<style>');
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist/index.html'), html);
console.log(`dist/index.html  ${(html.length / 1024).toFixed(0)} KB  v${pkg.version}`);
