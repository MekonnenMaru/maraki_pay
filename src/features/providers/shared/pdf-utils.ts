import { PDFParse } from 'pdf-parse';

/** Providers. Plain text from a receipt PDF. */
export async function extractPdfText(buffer: ArrayBuffer | Buffer): Promise<string | null> {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const parser = new PDFParse({ data });
  try {
    const result = await parser.getText();
    return result.text.replace(/\s+/g, ' ').trim();
  } catch {
    return null;
  } finally {
    await parser.destroy();
  }
}
