import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { filesIn, paths, root, stop, writeEntry } from "./film.ts";

/** 場所を渡さないと、Remotion は断りなくブラウザをダウンロードする */
export const findBrowser = (project = root) => {
  const found = process.env.FILM_BROWSER ?? filesIn(join(project, "node_modules/.remotion")).find((f) => /^(chrome-)?headless[-_]shell(\.exe)?$/.test(basename(f)));
  return found && existsSync(found) ? found : null;
};
export const browserPath = () => {
  const found = findBrowser();
  if (!found) stop("描画用のブラウザが、このプロジェクトに無い。勝手には取りに行かない\n次: ダウンロードしてよいか利用者に聞き、よければこのフォルダで pnpm exec remotion browser ensure（手元にあるなら FILM_BROWSER に場所を渡す）", 2, "requirement_missing");
  return found;
};

type Still = typeof import("@remotion/renderer").renderStill;

export const openStage = async (film: string, inputProps: Record<string, unknown>) => {
  const browserExecutable = browserPath();
  writeEntry(film);
  const { bundle } = await import("@remotion/bundler");
  const { openBrowser, renderStill, selectComposition } = await import("@remotion/renderer");
  /** 残すと、撮るたびに50MB以上が一時フォルダに溜まる */
  const outDir = mkdtempSync(join(tmpdir(), "film-stage-"));
  process.on("exit", () => rmSync(outDir, { recursive: true, force: true }));
  const serveUrl = await bundle({ entryPoint: paths(film).entry, publicDir: join(root, "public"), outDir });
  const puppeteerInstance = await openBrowser("chrome", { browserExecutable });
  const shared = { serveUrl, inputProps, puppeteerInstance, browserExecutable };
  const composition = await selectComposition({ ...shared, id: "Film" });
  return {
    still: (frame: number, output: string, more: Partial<Parameters<Still>[0]> = {}) => {
      mkdirSync(dirname(output), { recursive: true });
      return renderStill({ ...shared, composition, frame, output, ...more });
    },
    close: () => puppeteerInstance.close({ silent: true }),
  };
};
