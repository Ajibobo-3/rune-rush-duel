import puppeteer from '/home/claude/shots/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const mode = process.argv[2];
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], defaultViewport: { width: 1100, height: 1100 } });
const p = await b.newPage();
p.on('pageerror', e => console.error('PAGEERR', e.message));
await p.goto('http://localhost:5174/media/index.html', { waitUntil: 'networkidle0' });
await p.evaluate(() => window.ready);
const save = (path, url) => writeFileSync(path, Buffer.from(url.split(',')[1], 'base64'));
if (mode === 'stills') {
  await p.evaluate(() => window.setupVideo(1080));
  for (const t of process.argv.slice(3).map(Number)) save(`/home/claude/media/still_${t}.jpg`, await p.evaluate((t) => window.frame(t), t));
} else if (mode === 'images') {
  save('/home/claude/media/rune-rush-profile.png', await p.evaluate(() => window.avatar()));
  save('/home/claude/media/rune-rush-banner.png', await p.evaluate(() => window.banner()));
} else if (mode === 'cover') {
  save('/home/claude/media/rune-rush-article-cover.png', await p.evaluate(() => window.cover()));
} else if (mode === 'hypestills') {
  await p.evaluate(() => window.setupVideo(1080));
  for (const t of process.argv.slice(3).map(Number)) save(`/home/claude/media/hs_${t}.jpg`, await p.evaluate((t) => window.hype(t), t));
} else if (mode === 'upstills') {
  await p.evaluate(() => window.setupVideo(1080));
  for (const t of process.argv.slice(3).map(Number)) save(`/home/claude/media/us_${t}.jpg`, await p.evaluate((t) => window.update(t), t));
} else if (mode === 'update') {
  await p.evaluate(() => window.setupVideo(1080));
  const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '/home/claude/media/update_tmp.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let i = 0; i < 900; i++) {
    const url = await p.evaluate((t) => window.update(t), i / 30);
    if (!ff.stdin.write(Buffer.from(url.split(',')[1], 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg ' + c))));
} else if (mode === 'hype') {
  await p.evaluate(() => window.setupVideo(1080));
  const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '/home/claude/media/hype_tmp.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let i = 0; i < 600; i++) {
    const url = await p.evaluate((t) => window.hype(t), i / 30);
    if (!ff.stdin.write(Buffer.from(url.split(',')[1], 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg ' + c))));
} else if (mode === 'video') {
  await p.evaluate(() => window.setupVideo(1080));
  const ff = spawn('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '/home/claude/media/video_tmp.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  const N = 900;
  for (let i = 0; i < N; i++) {
    const url = await p.evaluate((t) => window.frame(t), i / 30);
    if (!ff.stdin.write(Buffer.from(url.split(',')[1], 'base64'))) await new Promise(r => ff.stdin.once('drain', r));
    if (i % 150 === 0) console.log('frame', i);
  }
  ff.stdin.end();
  await new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg ' + c))));
}
await b.close();
