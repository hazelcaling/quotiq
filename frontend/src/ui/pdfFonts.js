// Liberation Sans Narrow is bundled for PDF embedding so quotes look like
// Arial Narrow even when that font is not installed on the machine.
// License: GNU GPL v2 with the Liberation Font Exception — see
// src/fonts/LICENSE-LiberationSansNarrow.txt
export const PDF_FONT = "LiberationSansNarrow";

const FACES = [
  { file: "LiberationSansNarrow-Regular.ttf", style: "normal" },
  { file: "LiberationSansNarrow-Bold.ttf", style: "bold" },
  { file: "LiberationSansNarrow-Italic.ttf", style: "italic" },
  { file: "LiberationSansNarrow-BoldItalic.ttf", style: "bolditalic" },
];

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

let loading = null;

async function loadFaces() {
  if (loading) return loading;
  loading = Promise.all(FACES.map(async (face) => {
    const url = new URL(`../fonts/${face.file}`, import.meta.url);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Failed to load ${face.file}`);
    return { ...face, b64: toBase64(await res.arrayBuffer()) };
  }));
  return loading;
}

/** Liberation Sans Narrow italic faces are designed at -12 degrees. */
const ITALIC_ANGLE = -12;

/**
 * jsPDF reads `post.italic_angle`, but its own PostTable parser stores
 * `post.italicAngle`, so italic faces are embedded with ItalicAngle 0 and
 * without the italic flag. Patch the metadata before the font dictionary
 * is written so viewers account for the slant.
 */
function repairItalicMetadata(doc) {
  ["italic", "bolditalic"].forEach((style) => {
    const font = doc.internal.getFont(PDF_FONT, style);
    const meta = font && font.metadata;
    if (!meta) return;
    if (!meta.italicAngle) meta.italicAngle = ITALIC_ANGLE;
    // PDF FontDescriptor italic flag is bit 7 (value 64).
    meta.flags = (meta.flags || 32) | 64;
  });
}

/** Register the four Liberation Sans Narrow faces on a jsPDF document. */
export async function registerPdfFonts(doc) {
  const faces = await loadFaces();
  faces.forEach(({ file, style, b64 }) => {
    doc.addFileToVFS(file, b64);
    doc.addFont(file, PDF_FONT, style);
  });
  repairItalicMetadata(doc);
  doc.setFont(PDF_FONT, "normal");
}
