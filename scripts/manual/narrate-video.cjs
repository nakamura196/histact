/**
 * Add a spoken narration (ElevenLabs) to a recorded manual video. LOCAL ONLY.
 *
 *   ELEVENLABS_API_KEY=… node scripts/manual/narrate-video.cjs usecase-c
 *
 * Input:  docs/manual/video/scripts/<name>.json — each step's `narration` (falls back to its caption)
 *         scripts/manual/.video-work/<name>/info.json — step start times written by record-video.cjs
 *         the silent video (script.output)
 * Output: the same path as the silent video, with sound. The silent original is kept in the work
 *         directory (silent.mp4) so the narration can be redone without recording again.
 *
 * Each step's voice starts LEAD s after the step (when its caption appears). When the voice is
 * longer than the step, the step's last frame is held until the voice ends (+ GAP s), so the
 * screen never moves on while a sentence is still being spoken.
 * Voices are cached per text (voice/<hash>.mp3): changing one sentence re-synthesizes only that one.
 *
 * NARRATE_TTS=kokoro: local Kokoro voice (Japanese jf_alpha) through ~/git/blog/common/kokoro/say_ja.py; nothing is sent.
 *      KOKORO_PY (default: the kokoro-ja venv in ~/git/zenn), KOKORO_DIR (default: ~/git/blog/common/kokoro).
 *      Readings (e.g. ヒストアクト for HistAct) come from that folder's common table and <work>/narration/readings.csv.
 * NARRATE_TTS=say: offline dry run with the macOS voice (timing check; writes the video too — redo with ElevenLabs after).
 * Env: ELEVENLABS_API_KEY (otherwise read from 1Password, ELEVENLABS_OP_REF), ELEVEN_MODEL (default: a "v4"
 *      model the API lists), ELEVEN_VOICE (default: 中村覚 Professional Voice Clone, as in ~/git/blog).
 * Requires /opt/homebrew/bin/ffmpeg, ffprobe.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '../..');
const VIDEO_DIR = path.join(REPO, 'docs/manual/video');
const WORK = path.join(__dirname, '.video-work');
const FFMPEG = process.env.FFMPEG ?? '/opt/homebrew/bin/ffmpeg';
const FFPROBE = process.env.FFPROBE ?? '/opt/homebrew/bin/ffprobe';
// Professional Voice Clone「中村覚」(same as ~/git/blog/common/narration/elevenlabs-tts.mjs)
const VOICE = process.env.ELEVEN_VOICE ?? 'z52ElTqoKCvL4B34S5wD';
const OP_REF = process.env.ELEVENLABS_OP_REF ?? 'op://Personal/hiraga-da-web/elevenlabs_api_key';
// Settings from ~/git/zenn/scripts/media/lecture_narration_workflow.md (tested against clipping).
const VOICE_SETTINGS = { stability: 0.5, similarity_boost: 0.65, style: 0.0, use_speaker_boost: false };
const LEAD = 0.3;
const GAP = 0.5;

const duration = (f) => Number(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).trim());

let cachedKey = null;
/** The key stays in memory only: environment variable, or 1Password (no plain-text file on disk). */
function apiKey() {
  if (cachedKey) return cachedKey;
  const env = (process.env.ELEVENLABS_API_KEY ?? '').trim();
  cachedKey = env && !env.startsWith('op://') ? env : execFileSync('op', ['read', env || OP_REF], { encoding: 'utf8' }).trim();
  return cachedKey;
}

async function eleven(url, init = {}) {
  const key = apiKey();
  const res = await fetch(`https://api.elevenlabs.io${url}`, { ...init, headers: { 'xi-api-key': key, ...(init.headers ?? {}) } });
  if (!res.ok) throw new Error(`ElevenLabs ${url}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res;
}

const HOME = process.env.HOME ?? '';
const KOKORO_PY = process.env.KOKORO_PY ?? path.join(HOME, 'git/zenn/scripts/media/kokoro-ja/.venv/bin/python');
const KOKORO_DIR = process.env.KOKORO_DIR ?? path.join(HOME, 'git/blog/common/kokoro');

async function pickModel() {
  if (process.env.NARRATE_TTS === 'say') return 'say';
  if (process.env.NARRATE_TTS === 'kokoro') return 'kokoro';
  if (process.env.ELEVEN_MODEL) return process.env.ELEVEN_MODEL;
  const models = await (await eleven('/v1/models')).json();
  const v4 = models.filter((m) => /v4/i.test(m.model_id) && m.can_do_text_to_speech !== false);
  if (!v4.length) throw new Error(`v4 のモデルが見つかりません。ELEVEN_MODEL で指定してください: ${models.map((m) => m.model_id).join(', ')}`);
  return v4[0].model_id;
}

async function synth(text, model, dir) {
  // NARRATE_TTS=say: offline dry run with the macOS voice (checks the timing only; nothing is sent).
  if (process.env.NARRATE_TTS === 'say') {
    const file = path.join(dir, `say-${crypto.createHash('sha1').update(text).digest('hex').slice(0, 16)}.m4a`);
    if (!fs.existsSync(file)) execFileSync('say', ['-v', 'Kyoko', '-o', file, '--file-format=m4af', text]);
    return file;
  }
  if (model === 'kokoro') {
    const file = path.join(dir, `kokoro-${crypto.createHash('sha1').update(text).digest('hex').slice(0, 16)}.wav`);
    if (fs.existsSync(file)) return file;
    const txt = `${file}.txt`;
    fs.writeFileSync(txt, text);
    // The project folder (for readings.csv) is the video's work folder.
    execFileSync(KOKORO_PY, [path.join(KOKORO_DIR, 'say_ja.py'), txt, file, path.dirname(dir)], { stdio: ['ignore', 'ignore', 'inherit'] });
    fs.rmSync(txt);
    return file;
  }
  const hash = crypto.createHash('sha1').update(JSON.stringify([text, model, VOICE, VOICE_SETTINGS])).digest('hex').slice(0, 16);
  const file = path.join(dir, `${hash}.mp3`);
  if (fs.existsSync(file)) return file;
  const res = await eleven(`/v1/text-to-speech/${VOICE}?output_format=mp3_44100_192`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: model, language_code: 'ja', voice_settings: VOICE_SETTINGS }),
  });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return file;
}

(async () => {
  const name = process.argv[2];
  if (!name) throw new Error('usage: node scripts/manual/narrate-video.cjs <script name>');
  const script = JSON.parse(fs.readFileSync(path.join(VIDEO_DIR, 'scripts', `${name}.json`), 'utf8'));
  const work = path.join(WORK, name);
  const out = path.join(VIDEO_DIR, script.output);
  const silent = path.join(work, 'silent.mp4');
  const silentInfo = path.join(work, 'info-silent.json');
  // A fresh recording (newer than the kept silent copy) replaces it; otherwise narrate the kept one again
  // with its own timings (info.json then holds the narrated timeline).
  const fresh = !fs.existsSync(silent) || !fs.existsSync(silentInfo) || fs.statSync(path.join(work, 'info.json')).mtimeMs > fs.statSync(silentInfo).mtimeMs + 1000;
  if (fresh) fs.copyFileSync(out, silent);
  const info = JSON.parse(fs.readFileSync(fresh ? path.join(work, 'info.json') : silentInfo, 'utf8'));
  const total = duration(silent);

  // info.steps are the recorded (on-camera) steps, in order.
  const onCamera = script.steps.filter((s) => !s.cut);
  if (onCamera.length !== info.steps.length) throw new Error(`台本の場面数 ${onCamera.length} と撮影記録 ${info.steps.length} が合いません。撮り直してください`);

  const model = await pickModel();
  const voiceDir = path.join(work, 'voice');
  fs.mkdirSync(voiceDir, { recursive: true });
  const voiceName = model === 'kokoro' ? 'kokoro jf_alpha' : model === 'say' ? 'say Kyoko' : VOICE;
  console.log(`model ${model}, voice ${voiceName}`);

  const segs = [];
  for (const [i, s] of onCamera.entries()) {
    const from = i === 0 ? 0 : info.steps[i].at;
    const to = i + 1 < info.steps.length ? info.steps[i + 1].at : total;
    const text = (s.narration ?? s.caption ?? '').trim();
    let voice = null;
    let len = 0;
    if (text) {
      voice = await synth(text, model, voiceDir);
      len = duration(voice);
    }
    const lead = i === 0 ? info.steps[0].at + LEAD : LEAD;
    const hold = Math.max(0, lead + len + GAP - (to - from));
    segs.push({ from, to, voice, len, lead, hold });
    console.log(`  ${String(i + 1).padStart(2)} ${(to - from).toFixed(1)}s + hold ${hold.toFixed(1)}s  voice ${len.toFixed(1)}s  ${text.slice(0, 30)}`);
  }

  // One ffmpeg pass: cut the video at the step boundaries, hold each step's last frame when needed,
  // join, and lay each voice at its step's new start time.
  const parts = [];
  const audio = [];
  let t = 0;
  const vf = segs.map((g, i) => {
    parts.push(`[v${i}]`);
    if (g.voice) audio.push({ file: g.voice, at: t + g.lead });
    t += g.to - g.from + g.hold;
    return `[0:v]trim=start=${g.from.toFixed(3)}:end=${g.to.toFixed(3)},setpts=PTS-STARTPTS${g.hold > 0 ? `,tpad=stop_mode=clone:stop_duration=${g.hold.toFixed(3)}` : ''}[v${i}]`;
  });
  const af = audio.map((a, j) => `[${j + 1}:a]adelay=${Math.round(a.at * 1000)}:all=1[a${j}]`);
  const graph = [
    ...vf,
    `${parts.join('')}concat=n=${parts.length}:v=1:a=0[v]`,
    ...af,
    `${audio.map((_, j) => `[a${j}]`).join('')}amix=inputs=${audio.length}:normalize=0:duration=longest,apad[a]`,
  ].join(';');
  const tmp = path.join(work, 'narrated.mp4');
  execFileSync(FFMPEG, [
    '-y', '-v', 'error', '-i', silent, ...audio.flatMap((a) => ['-i', a.file]),
    '-filter_complex', graph, '-map', '[v]', '-map', '[a]', '-t', t.toFixed(3),
    '-c:v', 'libx264', '-crf', String(script.crf ?? 28), '-preset', 'slow', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', tmp,
  ]);
  fs.renameSync(tmp, out);
  // Keep info.json in step with the new timeline (for the README's durations and captions).
  let at = 0;
  const narrated = { ...info, duration: duration(out), size: fs.statSync(out).size, narrated: { model, voice: voiceName } };
  narrated.steps = info.steps.map((st, i) => {
    const r = { ...st, at: +at.toFixed(1) };
    at += segs[i].to - segs[i].from + segs[i].hold;
    return r;
  });
  fs.writeFileSync(path.join(work, 'info.json'), JSON.stringify(narrated, null, 2));
  fs.writeFileSync(path.join(work, 'info-silent.json'), JSON.stringify(info, null, 2));
  console.log(`${script.output}: ${narrated.duration.toFixed(1)}s, ${(narrated.size / 1e6).toFixed(2)} MB (narrated)`);
})().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
