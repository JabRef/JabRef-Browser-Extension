import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TAB = { id: 1, url: "https://example.org/post", title: "My post" };

let listeners;
let detectedTranslators;

function event(name) {
  return { addListener: (listener) => (listeners[name] = listener) };
}

// Firefox has no `offscreen` API, so translators are run by messaging the tab
function createBrowserMock() {
  return {
    action: { enable: vi.fn(), setTitle: vi.fn() },
    runtime: { onMessage: event("onMessage"), sendMessage: vi.fn() },
    scripting: { executeScript: vi.fn().mockResolvedValue([]) },
    storage: { sync: { get: vi.fn(async (defaults) => defaults) } },
    tabs: {
      onRemoved: event("onRemoved"),
      onUpdated: event("onUpdated"),
      query: vi.fn().mockResolvedValue([TAB]),
      sendMessage: vi.fn(async (_tabId, message) =>
        message.type === "detectTranslators" ? { translatorsInfo: detectedTranslators } : undefined,
      ),
    },
  };
}

async function openPopupOnPageWith(translatorsInfo) {
  detectedTranslators = translatorsInfo;
  const { default: background } = await import("../src/entrypoints/background.ts");
  background.main();
  // The title is set once the detection of translators is finished
  await vi.waitFor(() => expect(browser.action.setTitle).toHaveBeenCalled());

  return listeners.onMessage({ type: "popupOpened" }, {});
}

function entriesSentToJabRef() {
  return fetch.mock.calls
    .filter(([, options]) => options.method === "POST")
    .map(([, options]) => options.body);
}

describe("Opening the popup", () => {
  beforeEach(() => {
    listeners = {};
    vi.resetModules();
    vi.stubGlobal("browser", createBrowserMock());
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, status: 200 })),
    );
    for (const method of ["debug", "error", "log"]) {
      vi.spyOn(console, method).mockImplementation(() => {});
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // https://github.com/JabRef/JabRef-Browser-Extension/issues/720
  it("imports the page as a simple webpage if no translator was found", async () => {
    await expect(openPopupOnPageWith([])).resolves.toEqual({ ok: true });

    const entries = entriesSentToJabRef();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toContain(`title={${TAB.title}}`);
    expect(entries[0]).toContain(`url = {${TAB.url}}`);
  });

  it("runs the translators that were found", async () => {
    const translatorsInfo = [{ label: "arXiv.org", path: "translators/arXiv.org.js" }];

    await expect(openPopupOnPageWith(translatorsInfo)).resolves.toEqual({ ok: true });

    expect(browser.tabs.sendMessage).toHaveBeenLastCalledWith(TAB.id, {
      type: "runTranslators",
      url: TAB.url,
      translatorsInfo,
    });
    expect(entriesSentToJabRef()).toEqual([]);
  });
});
