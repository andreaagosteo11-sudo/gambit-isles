// Downloads the two open-licence (SIL OFL) fonts so the app works offline.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
const base = 'https://raw.githubusercontent.com/google/fonts/main/ofl/';
const files = [
  ['lilitaone/LilitaOne-Regular.ttf', 'fonts/LilitaOne-Regular.ttf'],
  ['lilitaone/OFL.txt', 'fonts/LilitaOne-OFL.txt'],
  ['nunito/Nunito%5Bwght%5D.ttf', 'fonts/Nunito.ttf'],
  ['nunito/OFL.txt', 'fonts/Nunito-OFL.txt'],
];
mkdirSync('fonts', { recursive: true });
for (const [src, dst] of files) {
  if (existsSync(dst)) { console.log('have', dst); continue; }
  const res = await fetch(base + src);
  if (!res.ok) throw new Error(`${res.status} for ${src}`);
  writeFileSync(dst, Buffer.from(await res.arrayBuffer()));
  console.log('got ', dst);
}
