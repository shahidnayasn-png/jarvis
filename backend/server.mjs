import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotEnv(path.join(__dirname, '.env'));

const PORT = Number(process.env.PORT || 8787);
const PROXY_AUTH_TOKEN = process.env.PROXY_AUTH_TOKEN || '';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY || '';
const DEFAULT_ELEVEN_VOICE = process.env.ELEVENLABS_VOICE_ID || 'onwK4e9ZLuTAKqWW03F9';
const GOOGLE_TTS_API_KEY = process.env.GOOGLE_TTS_API_KEY || '';

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(data));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function isAuthorized(req) {
  if (!PROXY_AUTH_TOKEN) return true;
  const header = req.headers.authorization || '';
  return header === `Bearer ${PROXY_AUTH_TOKEN}`;
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  if (req.url === '/health' && req.method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      geminiConfigured: Boolean(GEMINI_API_KEY),
      elevenLabsConfigured: Boolean(ELEVENLABS_API_KEY),
      googleTtsConfigured: Boolean(GOOGLE_TTS_API_KEY),
    });
    return;
  }

  if (!isAuthorized(req)) {
    sendJson(res, 401, { error: 'Unauthorized proxy request' });
    return;
  }

  try {
    const body = await readJsonBody(req);

    if (req.url === '/api/jarvis/chat' && req.method === 'POST') {
      if (!GEMINI_API_KEY) {
        sendJson(res, 503, { error: 'GEMINI_API_KEY not configured on proxy' });
        return;
      }
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      );
      const data = await upstream.json();
      sendJson(res, upstream.status, data);
      return;
    }

    if (req.url === '/api/jarvis/summarize' && req.method === 'POST') {
      if (!GEMINI_API_KEY) {
        sendJson(res, 503, { error: 'GEMINI_API_KEY not configured on proxy' });
        return;
      }
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: String(body.prompt || '') }] }],
          }),
        }
      );
      const data = await upstream.json();
      const summary = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      sendJson(res, upstream.status, { summary });
      return;
    }

    if (req.url === '/api/tts/elevenlabs' && req.method === 'POST') {
      if (!ELEVENLABS_API_KEY) {
        sendJson(res, 503, { error: 'ELEVENLABS_API_KEY not configured on proxy' });
        return;
      }
      const voiceId =
        body.voiceId && body.voiceId !== 'auto_deep_male'
          ? String(body.voiceId)
          : DEFAULT_ELEVEN_VOICE;

      const upstream = await fetch(
        `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'xi-api-key': ELEVENLABS_API_KEY,
          },
          body: JSON.stringify({
            text: String(body.text || ''),
            model_id: 'eleven_turbo_v2_5',
            voice_settings: {
              stability: 0.65,
              similarity_boost: 0.8,
              style: 0.25,
              use_speaker_boost: true,
            },
          }),
        }
      );
      if (!upstream.ok) {
        const err = await upstream.text();
        sendJson(res, upstream.status, { error: err });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      sendJson(res, 200, { audioBase64: buf.toString('base64') });
      return;
    }

    if (req.url === '/api/tts/google' && req.method === 'POST') {
      if (!GOOGLE_TTS_API_KEY) {
        sendJson(res, 503, { error: 'GOOGLE_TTS_API_KEY not configured on proxy' });
        return;
      }
      const upstream = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(GOOGLE_TTS_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: { text: String(body.text || '') },
            voice: {
              languageCode: 'en-GB',
              name: 'en-GB-Neural2-B',
              ssmlGender: 'MALE',
            },
            audioConfig: {
              audioEncoding: 'MP3',
              speakingRate: Number(body.speed || 0.94),
              pitch: -3.5,
            },
          }),
        }
      );
      const data = await upstream.json();
      sendJson(res, upstream.status, { audioBase64: data.audioContent || '' });
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal proxy error' });
  }
});

server.listen(PORT, () => {
  console.log(`JARVIS Secure Proxy listening on http://0.0.0.0:${PORT}`);
});
