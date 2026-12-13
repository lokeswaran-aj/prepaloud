import mammoth from "mammoth";
import { extractText } from "unpdf";
import {
  MAX_RESUME_BYTES,
  type AllowedResumeMimeType,
} from "@/lib/resume-schema";

const PDF_MAGIC = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04 (DOCX is OOXML ZIP)

const MAX_RAW_TEXT_CHARS = 60_000;

export class ResumeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResumeValidationError";
  }
}

export function sanitizeResumeFileName(originalName: string): string {
  const base = originalName
    .split(/[/\\]/)
    .pop()
    ?.replace(/[\x00-\x1f\x7f]+/g, "")
    .trim();

  if (!base) {
    return "resume.pdf";
  }
  return base.slice(0, 140);
}

export function detectResumeMimeType(
  fileName: string,
  declaredMime: string,
  buffer: Buffer,
): AllowedResumeMimeType {
  if (buffer.byteLength === 0) {
    throw new ResumeValidationError("The uploaded file is empty.");
  }

  if (buffer.byteLength > MAX_RESUME_BYTES) {
    throw new ResumeValidationError(
      "File exceeds the 5 MB limit. Choose a smaller PDF or DOCX.",
    );
  }

  const lowerName = fileName.toLowerCase();
  const isPdfMagic =
    buffer.byteLength >= PDF_MAGIC.length &&
    buffer.subarray(0, PDF_MAGIC.length).equals(PDF_MAGIC);
  const isZipMagic =
    buffer.byteLength >= ZIP_MAGIC.length &&
    buffer.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC);

  if (isPdfMagic && (declaredMime === "application/pdf" || lowerName.endsWith(".pdf"))) {
    return "application/pdf";
  }

  if (
    isZipMagic &&
    (declaredMime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      lowerName.endsWith(".docx"))
  ) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }

  if (lowerName.endsWith(".doc")) {
    throw new ResumeValidationError(
      "Legacy .doc files are not supported. Save the resume as PDF or DOCX and try again.",
    );
  }

  throw new ResumeValidationError(
    "Only valid PDF or DOCX resume files are supported.",
  );
}

function normalizeExtractedText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_RAW_TEXT_CHARS);
}

export async function extractResumeRawText(
  buffer: Buffer,
  mimeType: AllowedResumeMimeType,
): Promise<string> {
  if (mimeType === "application/pdf") {
    try {
      const result = await extractText(new Uint8Array(buffer), {
        mergePages: true,
      });
      return normalizeExtractedText(result.text);
    } catch {
      // Scanned or non-standard PDFs can still be parsed directly by Gemini Vision
      return "";
    }
  }

  const result = await mammoth.extractRawText({ buffer });
  const cleaned = normalizeExtractedText(result.value);
  if (cleaned.length < 30) {
    throw new ResumeValidationError(
      "Could not read text from this DOCX file. Upload a DOCX with text content or export it as a PDF.",
    );
  }

  return cleaned;
}
