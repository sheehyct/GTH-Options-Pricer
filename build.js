// Assemble the single-file page: template + embedded fonts + engine + app.
const fs = require('fs'), path = require('path');
const root = __dirname;
const b64 = f => fs.readFileSync(path.join(root, 'node_modules', f)).toString('base64');
const fonts = `
@font-face { font-family: "Martian Mono Variable"; font-style: normal; font-display: swap; font-weight: 100 800; font-stretch: 75% 112.5%;
  src: url(data:font/woff2;base64,${b64('@fontsource-variable/martian-mono/files/martian-mono-latin-wdth-normal.woff2')}) format("woff2"); }
@font-face { font-family: "Schibsted Grotesk Variable"; font-style: normal; font-display: swap; font-weight: 400 900;
  src: url(data:font/woff2;base64,${b64('@fontsource-variable/schibsted-grotesk/files/schibsted-grotesk-latin-wght-normal.woff2')}) format("woff2"); }`;
let html = fs.readFileSync(path.join(root, 'src/template.html'), 'utf8');
const put = (marker, text) => { if (!html.includes(marker)) throw new Error('missing ' + marker); html = html.replace(marker, () => text); };
put('/*FONTS*/', fonts);
put('/*ENGINE*/', fs.readFileSync(path.join(root, 'src/engine.js'), 'utf8'));
put('/*APP*/', fs.readFileSync(path.join(root, 'src/app.js'), 'utf8'));
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/index.html'), html);
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' KB');
