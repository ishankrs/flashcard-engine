"use client";

/**
 * Client-side PDF extraction + semantic chunking.
 *
 * PDFs never touch our server — we parse them in the browser with pdfjs-dist
 * and send only plain text chunks to the AI API. This is faster, cheaper,
 * and better for privacy.
 */

// Rough character-to-token ratio. Good enough for chunk sizing decisions.
const CHARS_PER_TOKEN = 4;
const TARGET_CHUNK_TOKENS = 1500;
const TARGET_CHUNK_CHARS = TARGET_CHUNK_TOKENS * CHARS_PER_TOKEN;
const MIN_CHUNK_CHARS = 500;

export interface ExtractedPdf {
  text: string;
  numPages: number;
  title?: string;
}

export async function extractPdfText(
  file: File,
  onProgress?: (page: number, total: number) => void,
): Promise<ExtractedPdf> {
  // Use the legacy build. pdfjs's modern build relies on features Turbopack
  // and some bundlers mangle (ReadableStream async iterators, etc.), which
  // manifests as "defined is not a function". Legacy build is transpiled for
  // broad compatibility and works everywhere.
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Self-hosted worker (copied into public/ by the postinstall script).
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }

  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buffer }).promise;
  const numPages = pdf.numPages;

  let title: string | undefined;
  try {
    const meta = await pdf.getMetadata();
    // info is an object with Title/Author/etc
    const info = meta.info as Record<string, unknown> | undefined;
    if (info && typeof info.Title === "string" && info.Title.trim()) {
      title = info.Title.trim();
    }
  } catch {
    // metadata is optional
  }

  const pageTexts: string[] = [];
  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    // Reconstruct lines using y-coordinates so paragraphs survive roughly intact
    const items = content.items as Array<{
      str: string;
      transform?: number[];
      hasEOL?: boolean;
    }>;
    let pageText = "";
    let lastY: number | null = null;
    for (const item of items) {
      const y = item.transform?.[5] ?? null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) {
        pageText += "\n";
      }
      pageText += item.str;
      if (item.hasEOL) pageText += "\n";
      lastY = y;
    }
    pageTexts.push(pageText);
    onProgress?.(i, numPages);
  }

  const text = pageTexts.join("\n\n").replace(/[ \t]+\n/g, "\n");
  return { text, numPages, title };
}

/**
 * Split extracted text into semantic chunks that fit comfortably in a single
 * AI prompt. Prefers to break on blank lines / headings to keep context.
 */
export function chunkText(text: string): string[] {
  const cleaned = text
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!cleaned) return [];

  // Split on blank lines as the primary boundary.
  const paragraphs = cleaned
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = "";

  for (const para of paragraphs) {
    // Very long paragraph → split into sentence-sized pieces before chunking.
    if (para.length > TARGET_CHUNK_CHARS) {
      const pieces = splitSentences(para);
      for (const piece of pieces) {
        if (current.length + piece.length + 2 > TARGET_CHUNK_CHARS) {
          if (current.trim().length >= MIN_CHUNK_CHARS) {
            chunks.push(current.trim());
            current = piece;
          } else {
            current += "\n" + piece;
          }
        } else {
          current += (current ? "\n" : "") + piece;
        }
      }
      continue;
    }

    if (current.length + para.length + 2 > TARGET_CHUNK_CHARS) {
      if (current.trim()) chunks.push(current.trim());
      current = para;
    } else {
      current += (current ? "\n\n" : "") + para;
    }
  }
  if (current.trim()) chunks.push(current.trim());

  // Collapse an undersized final chunk into the previous one.
  if (chunks.length >= 2 && chunks[chunks.length - 1].length < MIN_CHUNK_CHARS) {
    const last = chunks.pop()!;
    chunks[chunks.length - 1] = chunks[chunks.length - 1] + "\n\n" + last;
  }

  return chunks;
}

function splitSentences(text: string): string[] {
  // Simple sentence splitter. Good enough for chunking heuristics.
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/g)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Guess a reasonable deck title from extracted text when PDF metadata is empty.
 * Picks the first short, title-like line in the first chunk.
 */
export function guessTitleFromText(text: string, fallback: string): string {
  const firstPage = text.slice(0, 2000);
  const lines = firstPage
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines.slice(0, 10)) {
    if (line.length >= 4 && line.length <= 80 && !line.endsWith(".")) {
      return line;
    }
  }
  return fallback;
}
