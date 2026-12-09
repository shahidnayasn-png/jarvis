import { Directory, File, Paths } from 'expo-file-system';
import {
  getDocumentById,
  saveDocumentRecord,
  saveMemory,
  updateDocumentSummaryAndConsent,
} from '@/db/database';
import { isJarvisNativeAvailable, NativeOcrBridge } from '@/native/JarvisNative';
import { detectSensitiveContent, getSecureValue } from '@/services/securityService';
import { DocumentRecord, JarvisSettings } from '@/types/jarvis';
import { extractDatesFromDocumentText } from '@/utils/dateParser';

function ensureVaultDir(): Directory {
  const dir = new Directory(Paths.document, 'jarvis_vault');
  if (!dir.exists) {
    dir.create({ intermediates: true });
  }
  return dir;
}

export function inferDocumentCategory(text: string, fileName: string): string {
  const hay = `${fileName} ${text}`.toLowerCase();
  if (/passport|visa|boarding|flight|itinerary|ticket/.test(hay)) return 'Travel';
  if (/invoice|receipt|tax|bank|statement|bill|salary|rupees|inr|usd/.test(hay)) return 'Finance';
  if (/insurance|policy|premium|medical|prescription|lab|clinic/.test(hay)) return 'Health and fitness';
  if (/certificate|degree|transcript|course|syllabus|university/.test(hay)) return 'Education';
  if (/contract|offer|nda|agreement|meeting|report/.test(hay)) return 'Work';
  if (/architecture|spec|design|project|diagram/.test(hay)) return 'Projects';
  return 'Documents';
}

export function buildLocalSummary(title: string, ocrText: string): string {
  const cleaned = ocrText.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return `Stored "${title}" with no readable text detected.`;
  }
  const sentences = cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 12);
  if (sentences.length > 0) {
    return sentences.slice(0, 3).join(' ').slice(0, 360);
  }
  return cleaned.slice(0, 300) + (cleaned.length > 300 ? '...' : '');
}

export async function ingestDocumentFile(input: {
  sourceUri: string;
  fileName: string;
  mimeType: string;
  fileSize?: number;
  title?: string;
  alsoCreateMemory?: boolean;
}): Promise<DocumentRecord> {
  const vaultDir = ensureVaultDir();
  const safeName = `${Date.now()}_${input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  const srcFile = new File(input.sourceUri);
  const destFile = new File(vaultDir, safeName);
  await srcFile.copy(destFile);
  const destUri = destFile.uri;

  let ocrText = '';
  const isPdf =
    input.mimeType.includes('pdf') || input.fileName.toLowerCase().endsWith('.pdf');
  const isText =
    input.mimeType.startsWith('text/') ||
    /\.(txt|md|csv|json|log)$/i.test(input.fileName);

  if (isText) {
    ocrText = await destFile.text();
  } else if (isPdf && isJarvisNativeAvailable) {
    const res = await NativeOcrBridge.extractTextFromPdf(destUri, 12);
    ocrText = res.text;
  } else if (isJarvisNativeAvailable) {
    const res = await NativeOcrBridge.extractTextFromImage(destUri);
    ocrText = res.text;
  }

  const title = input.title?.trim() || input.fileName.replace(/\.[^.]+$/, '');
  const extractedDates = extractDatesFromDocumentText(ocrText);
  const expiryItem =
    extractedDates.find((d) => d.label.toLowerCase().includes('expir')) ??
    extractedDates.find((d) => d.label.toLowerCase().includes('due')) ??
    null;

  const categoryName = inferDocumentCategory(ocrText, input.fileName);
  const summary = buildLocalSummary(title, ocrText);
  const isSensitive = detectSensitiveContent(`${title} ${input.fileName} ${ocrText}`);

  const doc = await saveDocumentRecord({
    title,
    fileUri: destUri,
    fileName: input.fileName,
    mimeType: input.mimeType,
    fileSize: input.fileSize ?? 0,
    categoryName,
    ocrText,
    summary,
    extractedDates,
    expiryDate: expiryItem ? expiryItem.isoDate : null,
    isSensitive,
    cloudConsentGranted: false,
  });

  if (input.alsoCreateMemory !== false && ocrText.trim().length > 0) {
    await saveMemory({
      title: `Document: ${title}`,
      originalInput: `${title}. ${summary}`,
      structuredInfo: {
        summary,
        entities: [input.fileName, categoryName],
        dates: extractedDates.map((d) => ({ label: d.label, date: d.isoDate })),
      },
      categoryName,
      tags: ['document', categoryName.toLowerCase()],
      source: 'document',
      importance: expiryItem ? 'high' : 'medium',
      expiresAt: expiryItem ? expiryItem.isoDate : null,
      isSensitive,
    });
  }

  return doc;
}

export async function summarizeDocumentWithAi(
  docId: string,
  settings: JarvisSettings,
  isOnline: boolean,
  explicitConsent: boolean
): Promise<{ summary: string; usedCloud: boolean; requiresConsent?: boolean }> {
  const doc = await getDocumentById(docId);
  if (!doc) throw new Error('Document not found.');

  if (doc.isSensitive && !explicitConsent && !doc.cloudConsentGranted) {
    return {
      summary: doc.summary,
      usedCloud: false,
      requiresConsent: true,
    };
  }

  if (!isOnline || !settings.cloudAiEnabled) {
    const local = buildLocalSummary(doc.title, doc.ocrText);
    await updateDocumentSummaryAndConsent(doc.id, { summary: local });
    return { summary: local, usedCloud: false };
  }

  const proxyUrl = settings.backendProxyUrl.trim().replace(/\/+$/, '');
  const proxyToken = await getSecureValue('PROXY_AUTH_TOKEN');
  const directKey = await getSecureValue('DIRECT_GEMINI_KEY');

  const prompt = `Summarize this personal document concisely for the user ("Sir"). Extract key dates, expiry dates, IDs/titles, and action items. Do not invent facts.\n\nDocument Title: ${doc.title}\nExtracted Text:\n${doc.ocrText.slice(0, 12000)}`;

  let aiSummary: string | null = null;
  if (proxyUrl) {
    try {
      const res = await fetch(`${proxyUrl}/api/jarvis/summarize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(proxyToken ? { Authorization: `Bearer ${proxyToken}` } : {}),
        },
        body: JSON.stringify({ prompt }),
      });
      if (res.ok) {
        const data = (await res.json()) as { summary?: string };
        if (data.summary) aiSummary = data.summary;
      }
    } catch {
      // fallback below
    }
  } else if (directKey) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(directKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
          }),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as any;
        aiSummary = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
      }
    } catch {
      // fallback
    }
  }

  if (aiSummary) {
    await updateDocumentSummaryAndConsent(doc.id, {
      summary: aiSummary.trim(),
      cloudConsentGranted: explicitConsent || doc.cloudConsentGranted,
    });
    return { summary: aiSummary.trim(), usedCloud: true };
  }

  const local = buildLocalSummary(doc.title, doc.ocrText);
  return { summary: local, usedCloud: false };
}
