// Tiny static server for testing dist/ in a phone or desktop browser: npm run serve
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
const port = process.env.PORT || 8080;
createServer(async (req, res) => {
  try { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(await readFile('dist/index.html')); }
  catch { res.writeHead(500); res.end('Run "npm run build" first.'); }
}).listen(port, () => console.log(`Open http://localhost:${port}`));
