import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadPdf } from "../src/utils/downloads.js";
import { prepareForExport } from "../src/utils/prepareForExport.js";

function createDownloadsMock({ initialState = "in_progress" } = {}) {
  let nextId = 1;
  const items = new Map();
  const listeners = new Set();

  const download = vi.fn(async (options) => {
    const id = nextId++;
    items.set(id, {
      id,
      url: options.url,
      state: initialState,
      filename: initialState === "complete" ? "/Users/test/Downloads/paper.pdf" : "",
    });
    return id;
  });

  const search = vi.fn(async ({ id }) => {
    const item = items.get(id);
    return item ? [{ ...item }] : [];
  });

  const emitChanged = (delta) => {
    for (const listener of listeners) {
      listener(delta);
    }
  };

  return {
    items,
    download,
    search,
    emitChanged,
    onChanged: {
      addListener: vi.fn((listener) => listeners.add(listener)),
      removeListener: vi.fn((listener) => listeners.delete(listener)),
    },
  };
}

function createBrowserMock({ downloadPdfs = false, takeSnapshots = false, downloads } = {}) {
  const downloadsMock = downloads ?? createDownloadsMock();
  return {
    browser: {
      storage: {
        sync: {
          get: vi.fn(async (defaults) => ({
            ...defaults,
            downloadPdfs,
            takeSnapshots,
          })),
        },
      },
      downloads: {
        download: downloadsMock.download,
        search: downloadsMock.search,
        onChanged: downloadsMock.onChanged,
      },
    },
    downloads: downloadsMock,
  };
}

function finishDownload(downloads, id, { state = "complete", error, filename } = {}) {
  const item = downloads.items.get(id);
  item.state = state;
  item.filename = filename ?? "/Users/test/Downloads/paper.pdf";
  if (error) {
    item.error = error;
  }
  downloads.emitChanged({
    id,
    state: { current: state },
    ...(error ? { error: { current: error } } : {}),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("downloadPdf", () => {
  it("waits for the download to complete and returns its local path", async () => {
    const downloads = createDownloadsMock();
    vi.stubGlobal("browser", createBrowserMock({ downloads }).browser);

    const promise = downloadPdf("https://example.org/paper.pdf");
    await vi.waitFor(() => expect(downloads.search).toHaveBeenCalled());
    const id = [...downloads.items.keys()][0];
    finishDownload(downloads, id);

    await expect(promise).resolves.toBe("/Users/test/Downloads/paper.pdf");
    expect(downloads.download).toHaveBeenCalledWith({
      url: "https://example.org/paper.pdf",
      conflictAction: "uniquify",
      saveAs: false,
    });
    expect(downloads.onChanged.removeListener).toHaveBeenCalled();
  });

  it("returns the path when the download is already complete", async () => {
    const downloads = createDownloadsMock({ initialState: "complete" });
    vi.stubGlobal("browser", createBrowserMock({ downloads }).browser);

    await expect(downloadPdf("https://example.org/paper.pdf")).resolves.toBe(
      "/Users/test/Downloads/paper.pdf",
    );
    expect(downloads.onChanged.removeListener).toHaveBeenCalled();
  });

  it("rejects when the download is interrupted", async () => {
    const downloads = createDownloadsMock();
    vi.stubGlobal("browser", createBrowserMock({ downloads }).browser);

    const promise = downloadPdf("https://example.org/paper.pdf");
    await vi.waitFor(() => expect(downloads.search).toHaveBeenCalled());
    const id = [...downloads.items.keys()][0];
    finishDownload(downloads, id, { state: "interrupted", error: "SERVER_FORBIDDEN" });

    await expect(promise).rejects.toThrow("SERVER_FORBIDDEN");
    expect(downloads.onChanged.removeListener).toHaveBeenCalled();
  });
});

describe("prepareForExport", () => {
  it("keeps linked PDF URLs when the option is off", async () => {
    const { browser, downloads } = createBrowserMock({ downloadPdfs: false });
    vi.stubGlobal("browser", browser);
    const items = [
      {
        attachments: [
          {
            title: "Full Text PDF",
            url: "https://example.org/paper.pdf",
            mimeType: "application/pdf",
          },
        ],
      },
    ];

    await prepareForExport(items);

    expect(items[0].attachments[0].localPath).toBe("https://example.org/paper.pdf");
    expect(downloads.download).not.toHaveBeenCalled();
  });

  it("replaces linked PDF URLs with downloaded paths when the option is on", async () => {
    const downloads = createDownloadsMock({ initialState: "complete" });
    const { browser } = createBrowserMock({
      downloadPdfs: true,
      takeSnapshots: true,
      downloads,
    });
    vi.stubGlobal("browser", browser);
    const items = [
      {
        attachments: [
          {
            title: "Full Text PDF",
            url: "https://example.org/paper.pdf",
            mimeType: "application/pdf",
          },
          {
            title: "Snapshot",
            url: "https://example.org/article",
            mimeType: "text/html",
          },
          {
            title: "Dataset",
            url: "https://example.org/data.csv",
            mimeType: "text/csv",
          },
        ],
      },
    ];

    await prepareForExport(items);

    expect(items[0].attachments[0].localPath).toBe("/Users/test/Downloads/paper.pdf");
    expect(items[0].attachments[1].localPath).toBe("https://example.org/article");
    expect(items[0].attachments[2].localPath).toBe("https://example.org/data.csv");
    expect(downloads.download).toHaveBeenCalledTimes(1);
  });

  it("falls back to the linked PDF URL when downloading fails", async () => {
    const downloads = createDownloadsMock();
    downloads.download.mockRejectedValueOnce(new Error("network error"));
    const { browser } = createBrowserMock({ downloadPdfs: true, downloads });
    vi.stubGlobal("browser", browser);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const items = [
      {
        attachments: [
          {
            title: "Full Text PDF",
            url: "https://example.org/paper.pdf",
            mimeType: "application/pdf",
          },
        ],
      },
    ];

    await prepareForExport(items);

    expect(items[0].attachments[0].localPath).toBe("https://example.org/paper.pdf");
  });
});
