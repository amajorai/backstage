/**
 * A minimal PDF 1.4 writer, written by hand (no dependency): one page per
 * image, each page exactly the size of its image, the image embedded as a
 * JPEG (DCTDecode) XObject. Enough for "export these pages as a PDF".
 *
 * Layout: header, catalog (1), page tree (2), info (3), then per page a page
 * object, its content stream and its image; then the cross-reference table
 * with exact byte offsets, and the trailer.
 */

export interface PdfPage {
  /** Page size in PDF points (1/72 inch). */
  widthPt: number;
  heightPt: number;
  /** Pixel size of the JPEG. */
  imageWidth: number;
  imageHeight: number;
  /** Baseline JPEG bytes (as canvas.toBlob("image/jpeg") produces). */
  jpeg: Uint8Array;
}

export interface PdfInfo {
  title?: string;
  producer?: string;
}

/** CSS pixels are 1/96 inch, PDF points 1/72 inch. */
export const PT_PER_CSS_PX = 72 / 96;

const FIRST_PAGE_OBJECT = 4;
const OBJECTS_PER_PAGE = 3;

const encoder = new TextEncoder();

/** A number as PDF writes it: integers plain, others with up to 4 decimals. */
export const pdfNumber = (n: number): string =>
  Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));

/** A text string as UTF-16BE hex with a byte order mark (any language). */
export const pdfTextString = (text: string): string => {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++) {
    hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  }
  return `<${hex}>`;
};

class PdfBuffer {
  private readonly chunks: Uint8Array[] = [];
  private length = 0;
  readonly offsets: number[] = [];

  get size(): number {
    return this.length;
  }

  bytes(chunk: Uint8Array): void {
    this.chunks.push(chunk);
    this.length += chunk.length;
  }

  text(value: string): void {
    this.bytes(encoder.encode(value));
  }

  /** Start object `id`, remembering its byte offset for the xref table. */
  object(id: number, body: string): void {
    this.offsets[id] = this.length;
    this.text(`${id} 0 obj\n${body}\nendobj\n`);
  }

  stream(id: number, dict: string, data: Uint8Array): void {
    this.offsets[id] = this.length;
    this.text(`${id} 0 obj\n<< ${dict} /Length ${data.length} >>\nstream\n`);
    this.bytes(data);
    this.text("\nendstream\nendobj\n");
  }

  toBytes(): Uint8Array {
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, at);
      at += chunk.length;
    }
    return out;
  }
}

/** Build a PDF file with one page per image. Throws for an empty page list. */
export const buildPdf = (pages: PdfPage[], info: PdfInfo = {}): Uint8Array => {
  if (pages.length === 0) {
    throw new Error("A PDF needs at least one page");
  }
  const pdf = new PdfBuffer();
  // Binary comment so tools treat the file as binary
  pdf.text("%PDF-1.4\n%âãÏÓ\n");

  const pageIds = pages.map((_, i) => FIRST_PAGE_OBJECT + i * OBJECTS_PER_PAGE);
  pdf.object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  pdf.object(
    2,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`
  );
  const infoParts = [
    `/Producer ${pdfTextString(info.producer ?? "Backstage")}`,
  ];
  if (info.title) {
    infoParts.push(`/Title ${pdfTextString(info.title)}`);
  }
  pdf.object(3, `<< ${infoParts.join(" ")} >>`);

  for (const [i, page] of pages.entries()) {
    const pageId = pageIds[i];
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const w = pdfNumber(page.widthPt);
    const h = pdfNumber(page.heightPt);
    pdf.object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`
    );
    // Scale the unit image square to the page and paint it
    pdf.stream(
      contentId,
      "",
      encoder.encode(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`)
    );
    pdf.stream(
      imageId,
      `/Type /XObject /Subtype /Image /Width ${page.imageWidth} /Height ${page.imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      page.jpeg
    );
  }

  const objectCount = FIRST_PAGE_OBJECT + pages.length * OBJECTS_PER_PAGE;
  const xrefOffset = pdf.size;
  let xref = `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
  for (let id = 1; id < objectCount; id++) {
    xref += `${String(pdf.offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  pdf.text(xref);
  pdf.text(
    `trailer\n<< /Size ${objectCount} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );
  return pdf.toBytes();
};
