import { renderToPipeableStream } from "react-dom/server";
import { PassThrough } from "node:stream";
import { StaticRouter } from "react-router-dom";
import type { HelmetServerState } from "react-helmet-async";
import {LocaleContext,languageOf,translate,identity} from "./i18n/locale";
import ar from "./i18n/ar.json";
import App from "./App";
import type { BuildContent } from "./commerce/BuildContent";
export async function render(path: string, content: BuildContent = {}) {
  const lang=languageOf(path);
  const context: { helmet?: HelmetServerState } = {};
  const html = await new Promise<string>((resolve, reject) => {
    const out = new PassThrough();
    out.setEncoding("utf8");
    let text = "";
    out.on("data", (part) => {
      text += part.toString();
    });
    // React's streaming renderer can pad incomplete UTF-8 buffer boundaries with NUL.
    out.on("end", () => resolve(text.replace(/\0/g,"")));
    out.on("error", reject);
    const stream = renderToPipeableStream(
      <StaticRouter basename={lang==="ar"?"/ar":"/"} location={path}>
        <LocaleContext.Provider value={{lang,t:lang==="ar"?translate(ar):identity}}>
        <App helmetContext={context} content={content} />
        </LocaleContext.Provider>
      </StaticRouter>,
      {
        onAllReady() {
          stream.pipe(out);
        },
        onError: reject,
      },
    );
  });
  const h = context.helmet;
  return {
    html,
    head: h
      ? [h.title, h.meta, h.link, h.script].map((v) => v.toString()).join("\n")
      : "",
  };
}
