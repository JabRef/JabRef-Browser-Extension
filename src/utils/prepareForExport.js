import { downloadPdf } from "./downloads.js";

export async function prepareForExport(items) {
  const { takeSnapshots, downloadPdfs } = await browser.storage.sync.get({
    takeSnapshots: false,
    downloadPdfs: false,
  });

  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    for (var j = 0; j < item.attachments.length; j++) {
      var attachment = item.attachments[j];

      var isLink =
        attachment.mimeType === "text/html" || attachment.mimeType === "application/xhtml+xml";
      if (isLink && attachment.snapshot !== false) {
        // Snapshot
        if (takeSnapshots && attachment.url) {
          attachment.localPath = attachment.url;
        } else {
          // Ignore
        }
      } else {
        // Normal file
        // Pretend we downloaded the file since otherwise it is not exported
        if (attachment.url) {
          if (downloadPdfs && attachment.mimeType === "application/pdf") {
            try {
              attachment.localPath = await downloadPdf(attachment.url);
            } catch (error) {
              console.warn(`JabRef: Failed to download PDF ${attachment.url}`, error);
              attachment.localPath = attachment.url;
            }
          } else {
            attachment.localPath = attachment.url;
          }
        }
      }
    }

    // Fix date string
    if (item.accessDate) {
      item.accessDate = new Date().toISOString();
    }
  }
}
