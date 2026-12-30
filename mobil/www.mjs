// A weboldalból összerakja az appba kerülő mappát (www). Ami itt nincs felsorolva, nem kerül a telefonra.
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
const root = new URL('../', import.meta.url), out = new URL('www/', import.meta.url);
await rm(out, { recursive: true, force: true }); await mkdir(out);
for (const f of ['app', 'fonts', 'vendor', 'config.js', 'legal.js', 'site.css', 'aszf.html', 'adatkezeles.html', 'elallas.html', 'elallas.js']) await cp(new URL(f, root), new URL(f, out), { recursive: true });
// Az appban nincs böngésző-gyorstár, a fájlok a telefonon vannak.
for (const f of ['app/sw.js', 'app/manifest.webmanifest']) await rm(new URL(f, out));
// A jogi oldalak "kezdőlap" hivatkozása is a naplóba vigyen, ne a reklámoldalra.
await writeFile(new URL('index.html', out), '<!DOCTYPE html><html lang="hu"><head><meta charset="utf-8"><title>Eladási napló</title><script>location.replace("app/index.html")</script></head><body></body></html>\n');
