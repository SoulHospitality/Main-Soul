// The website's document helper (Client/src/admin/utils/brandDocument.js) loads jspdf only inside
// downloadDocumentPdf, a browser download the app never calls: the app prints and shares PDFs with expo-print.
// Metro still has to resolve the import, so it gets this stand-in instead of a browser-only library.
export class jsPDF {
  constructor() {
    throw new Error('PDF download runs on the website; the app uses Print / PDF.');
  }
}
export default { jsPDF };
