export async function downloadPdf(url) {
  let downloadId;
  let resolveFinished;
  const finished = new Promise((resolve) => {
    resolveFinished = resolve;
  });

  const onChanged = (delta) => {
    if (
      delta.id === downloadId &&
      (delta.state?.current === "complete" || delta.state?.current === "interrupted")
    ) {
      resolveFinished();
    }
  };

  browser.downloads.onChanged.addListener(onChanged);
  try {
    downloadId = await browser.downloads.download({
      url,
      conflictAction: "uniquify",
      saveAs: false,
    });

    let [item] = await browser.downloads.search({ id: downloadId });
    if (item && item.state !== "complete" && item.state !== "interrupted") {
      await finished;
      [item] = await browser.downloads.search({ id: downloadId });
    }

    if (!item || item.state !== "complete" || !item.filename) {
      throw new Error(`PDF download failed: ${item?.error || item?.state || "unknown error"}`);
    }

    return item.filename;
  } finally {
    browser.downloads.onChanged.removeListener(onChanged);
  }
}
