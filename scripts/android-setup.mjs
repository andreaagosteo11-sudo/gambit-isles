// Runs once after "cap add android": portrait lock, game-friendly window and version from package.json.
import { readFileSync, writeFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const mf = 'android/app/src/main/AndroidManifest.xml';
let m = readFileSync(mf, 'utf8');
if (!m.includes('screenOrientation')) m = m.replace('<activity', '<activity\n            android:screenOrientation="portrait"');
writeFileSync(mf, m);
const gradle = 'android/app/build.gradle';
let g = readFileSync(gradle, 'utf8');
const [a, b, c] = pkg.version.split('.').map(Number);
g = g.replace(/versionCode \d+/, `versionCode ${a * 10000 + b * 100 + c}`).replace(/versionName "[^"]*"/, `versionName "${pkg.version}"`);
writeFileSync(gradle, g);
console.log('android: portrait lock + version', pkg.version);
