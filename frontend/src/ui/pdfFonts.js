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

/** Register the four Liberation Sans Narrow faces on a jsPDF document. */
export async function registerPdfFonts(doc) {
  const faces = await loadFaces();
  faces.forEach(({ file, style, b64 }) => {
    doc.addFileToVFS(file, b64);
    doc.addFont(file, PDF_FONT, style);
  });
  doc.setFont(PDF_FONT, "normal");
}
