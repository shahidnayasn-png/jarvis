const LOCAL_DIM = 128;

const CONCEPT_GROUPS: string[][] = [
  ['bike', 'motorcycle', 'car', 'vehicle', 'petrol', 'fuel', 'gas', 'mileage', 'service'],
  ['insurance', 'policy', 'premium', 'coverage', 'expire', 'expiry', 'renewal', 'renew'],
  ['passport', 'visa', 'flight', 'travel', 'trip', 'hotel', 'ticket', 'airport', 'id'],
  ['money', 'rupees', 'rs', 'inr', 'usd', 'dollar', 'spent', 'expense', 'cost', 'paid', 'bill', 'budget'],
  ['movie', 'film', 'watch', 'series', 'show', 'cinema', 'entertainment', 'music', 'book'],
  ['learn', 'study', 'course', 'kotlin', 'react', 'typescript', 'android', 'education', 'tutorial'],
  ['project', 'app', 'build', 'idea', 'architecture', 'automation', 'feature', 'code', 'software'],
  ['call', 'meeting', 'friend', 'family', 'doctor', 'appointment', 'work', 'office', 'client'],
  ['health', 'gym', 'workout', 'medicine', 'fitness', 'run', 'sleep', 'water', 'diet'],
  ['document', 'pdf', 'scan', 'receipt', 'invoice', 'certificate', 'license', 'contract'],
  ['remind', 'reminder', 'tomorrow', 'today', 'deadline', 'due', 'schedule', 'task', 'pending'],
  ['internet', 'wifi', 'electricity', 'rent', 'subscription', 'utility', 'monthly'],
];

const WORD_TO_CONCEPT = new Map<string, number>();
CONCEPT_GROUPS.forEach((group, idx) => {
  group.forEach((word) => WORD_TO_CONCEPT.set(word, idx));
});

function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function normalizeVector(vec: number[]): number[] {
  let mag = 0;
  for (let i = 0; i < vec.length; i++) {
    mag += vec[i] * vec[i];
  }
  if (mag === 0) return vec;
  const inv = 1 / Math.sqrt(mag);
  return vec.map((v) => Number((v * inv).toFixed(6)));
}

export function computeLocalEmbedding(text: string): number[] {
  const vec = new Array<number>(LOCAL_DIM).fill(0);
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  if (!clean) return vec;

  const words = clean.split(/\s+/).filter(Boolean);

  // Concept buckets occupy dims 0..23 (strong semantic signal)
  for (const w of words) {
    const conceptIdx = WORD_TO_CONCEPT.get(w);
    if (conceptIdx !== undefined) {
      vec[conceptIdx % 24] += 2.4;
    }
    // Simple stem check
    if (w.length > 4) {
      const stem = w.replace(/(ing|ed|es|s)$/, '');
      const stemConcept = WORD_TO_CONCEPT.get(stem);
      if (stemConcept !== undefined) {
        vec[stemConcept % 24] += 1.8;
      }
      const bucket = 24 + (fnv1a(stem) % (LOCAL_DIM - 24));
      vec[bucket] += 1.4;
    }

    const wordBucket = 24 + (fnv1a(w) % (LOCAL_DIM - 24));
    vec[wordBucket] += 1.5;

    // Character trigrams for fuzzy morphology matching
    if (w.length >= 3) {
      for (let i = 0; i <= w.length - 3; i++) {
        const tri = w.slice(i, i + 3);
        const triBucket = 24 + (fnv1a(tri) % (LOCAL_DIM - 24));
        vec[triBucket] += 0.45;
      }
    }
  }

  return normalizeVector(vec);
}

export function cosineSimilarity(a: number[] | null, b: number[] | null): number {
  if (!a || !b || a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}
