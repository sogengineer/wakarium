import { existsSync, readFileSync, realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { root, stop } from "./film.ts";

/** ほかのプログラムが、人の代わりに渡す注文。null は「おまかせ」（avoid と note だけは「無し」） */
export type Order = {
  version: 1;
  order_id: string;
  kind: "new";
  material_dir: string;
  visibility: "public" | "private";
  audience: { who: string | null; knows: string[] | null };
  message: string | null;
  include: { id: string; text: string }[] | null;
  avoid: string[] | null;
  title: string | null;
  voice: { speaker: string; name: string } | null;
  speed: number | null;
  example: string | null;
  note: string | null;
  max_bytes: number;
};
export type Decision = { field: string; value: string; why: string };

const FIELDS = ["version", "order_id", "kind", "material_dir", "visibility", "audience", "message", "include", "avoid", "title", "voice", "speed", "example", "note", "max_bytes"];
const NEVER_NULL = ["version", "order_id", "kind", "material_dir", "visibility", "audience", "max_bytes"];
export const DEFAULT_SPEED = 1;

/** 欄の書き忘れを「おまかせ」と読まない */
export const faults = (given: Record<string, unknown>) => [
  ...FIELDS.filter((f) => given[f] === undefined).map((f) => `${f} が無い`),
  ...NEVER_NULL.filter((f) => given[f] === null).map((f) => `${f} は null にできない`),
  ...Object.keys(given)
    .filter((f) => !FIELDS.includes(f))
    .map((f) => `知らない欄 ${f}`),
  ...(given.version === 1 ? [] : ["version が 1 でない"]),
  ...(given.kind === "new" ? [] : ['kind が "new" でない']),
  ...(typeof given.max_bytes === "number" && given.max_bytes > 0 ? [] : ["max_bytes が、0より大きい数でない"]),
];

/** 作業フォルダの中の注文は、作るエージェントが自分で書ける。外にある物だけを、人の注文と見る */
export const orderText = () => {
  const given = process.env.WAKARIUM_ORDER;
  if (!given) return null;
  if (!existsSync(given)) stop(`注文のファイルが無い: ${given}`);
  if (!relative(realpathSync(root), realpathSync(resolve(given))).startsWith("..")) stop(`注文が、作業フォルダの中にある: ${given}\n次: 頼んだ側が、作業フォルダの外に置く`);
  return readFileSync(given, "utf8");
};

export const readOrder = (): Order | null => {
  const text = orderText();
  if (text === null) return null;
  const given = JSON.parse(text);
  const wrong = faults(given);
  if (wrong.length) stop(`注文の形が違う: ${wrong.join("、")}`);
  return given;
};
