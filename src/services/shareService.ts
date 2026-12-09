import { NativeShareRawPayload } from '@/native/JarvisNative';
import { detectSensitiveContent } from '@/services/securityService';
import { SharedContentPayload } from '@/types/jarvis';
import { extractDatesFromDocumentText } from '@/utils/dateParser';

const URL_REGEX = /(https?:\/\/[^\s]+)/i;

export function analyzeSharedPayload(raw: NativeShareRawPayload): SharedContentPayload {
  const mime = (raw.mimeType || '').toLowerCase();
  const text = (raw.text || '').trim();
  const urlMatch = text.match(URL_REGEX);

  let type: SharedContentPayload['type'] = 'text';
  if (raw.fileUri) {
    if (mime.includes('pdf') || raw.fileName?.toLowerCase().endsWith('.pdf')) {
      type = 'pdf';
    } else if (mime.startsWith('image/')) {
      type = 'image';
    } else {
      type = 'file';
    }
  } else if (urlMatch) {
    type = 'url';
  }

  const detectedDates = text ? extractDatesFromDocumentText(text) : [];
  const isSensitiveLikely = detectSensitiveContent(`${text} ${raw.fileName || ''}`);

  return {
    type,
    text: text || undefined,
    url: urlMatch ? urlMatch[1] : undefined,
    fileUri: raw.fileUri,
    mimeType: raw.mimeType,
    fileName: raw.fileName,
    detectedDates,
    isSensitiveLikely,
  };
}

export function buildSharedPromptMessage(payload: SharedContentPayload): {
  title: string;
  question: string;
} {
  if (payload.type === 'pdf') {
    return {
      title: 'Shared PDF Received',
      question: `Sir, I've received "${payload.fileName || 'your PDF'}". Would you like me to extract its text via OCR and generate a summary?`,
    };
  }
  if (payload.type === 'image') {
    return {
      title: 'Shared Image / Screenshot',
      question: `Sir, I've received "${payload.fileName || 'this image'}". Shall I scan it with ML Kit OCR and index any important dates?`,
    };
  }
  if (payload.type === 'url') {
    return {
      title: 'Shared Link Detected',
      question: `Sir, would you like me to save this link (${payload.url}) as a reference in your memories?`,
    };
  }
  if (payload.detectedDates && payload.detectedDates.length > 0) {
    return {
      title: 'Date Found in Shared Message',
      question: `Sir, I found an important date (${payload.detectedDates[0].isoDate}). Would you like me to create a reminder or save this as a memory?`,
    };
  }
  return {
    title: 'Shared Content Received',
    question: payload.isSensitiveLikely
      ? 'Sir, this shared content may contain sensitive details. Would you like me to save it encrypted in your local vault?'
      : 'Sir, would you like me to save this shared note to your memories?',
  };
}
