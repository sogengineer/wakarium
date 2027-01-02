/**
 * 声のエンジン（VOICEVOX と同じ形の HTTP）への口。声を作る道具（tools/voice.ts）と、注文の道具が同じ物を使う。
 * 道具ごとに失敗の伝え方が違うので、ここでは止めずに投げる。
 */
import { beats } from "./beats.ts";
import type { SpokenVoice } from "./design.ts";

export const DEFAULT_URL = "http://127.0.0.1:10101";
export const RATE = 44100;
/** 声の番号と名前を、エンジンの一覧と照らすときの1件。uuid は、条件を引くためだけに持つ */
export type ListedVoice = { speaker: string; name: string; uuid: string | null };
export class EngineDown extends Error {}

export const wavSeconds = (buf: Buffer) => {
  let at = 12;
  let rate = 0;
  let align = 0;
  while (at + 8 <= buf.length) {
    const id = buf.toString("ascii", at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    if (id === "fmt ") {
      rate = buf.readUInt32LE(at + 12);
      align = buf.readUInt16LE(at + 20);
    }
    if (id === "data") {
      /** ある分だけで数えると、途中で切れた音が、できた声として使い回される */
      if (size > buf.length - at - 8) throw new Error("WAV が途中で切れている");
      const sec = size / align / rate;
      /** 標本化周波数や1標本の長さが0の音を通すと、秒数の無い声ができた行として使い回される */
      if (!(Number.isFinite(sec) && sec > 0)) break;
      return sec;
    }
    at += 8 + size + (size % 2);
  }
  throw new Error("WAV の長さを読めない");
};

/** どの声も同じ文を読むと、聞き比べられる。声を選ぶ前の速さも、台本が無いうちはこの文で測る */
export const SAMPLE_TEXT = "こんにちは。この声で、変更の要点と、確かめてほしい所を説明します。";
const PACE_TEXTS = [SAMPLE_TEXT, "人が書いた本文は変えずに、目印の間だけを書き替えます。", "付いたかどうかは、読み直した本文を見て決めます。", "同じときに入った直しは防げないので、見つけて知らせます。"];

export const engineAt = (url = process.env.TTS_URL ?? DEFAULT_URL) => {
  const ask = async (path: string, params: Record<string, string> = {}, init: RequestInit = {}) => {
    /** 本文もここで受け取らないと、途中で切れたときにエンジンの停止と分からない */
    const res = await fetch(`${url}${path}?${new URLSearchParams(params)}`, init)
      .then(async (r) => new Response(await r.arrayBuffer(), r))
      .catch((e: Error & { cause?: Error }) => {
        throw new EngineDown(`声のエンジンにつながらない（${url}）: ${e.cause?.message ?? e.message}`);
      });
    if (!res.ok) throw new Error(`${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res;
  };
  const post = (path: string, params: Record<string, string>, body?: object) => ask(path, params, { method: "POST", headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });

  /** 番号は、エンジンや版が違えば別の声を指す */
  const identity = async (): Promise<Pick<SpokenVoice, "engine" | "engine_uuid">> => {
    const { brand_name, name: own, uuid }: { brand_name?: string; name: string; uuid?: string } = await (await ask("/engine_manifest")).json();
    const engine = `${brand_name ?? own} ${await (await ask("/version")).json()}`;
    return uuid ? { engine, engine_uuid: uuid } : { engine };
  };
  const name = async () => (await identity()).engine;
  const voices = async (): Promise<ListedVoice[]> => {
    const speakers: { name: string; speaker_uuid?: string; styles: { id: number; name: string }[] }[] = await (await ask("/speakers")).json();
    return speakers.flatMap((s) => s.styles.map((style) => ({ speaker: String(style.id), name: `${s.name}（${style.name}）`, uuid: s.speaker_uuid ?? null })));
  };
  /** 条件の名前は、AivisSpeech だけが返す。取れなければ null（どの条件かを作らない） */
  const licenses = async () => {
    type Model = { manifest?: { license?: string | null; speakers?: { uuid: string }[] } };
    const models: Record<string, Model> = await ask("/aivm_models")
      .then((r) => r.json())
      .catch(() => ({}));
    const found = new Map<string, string>();
    for (const { manifest } of Object.values(models)) {
      const title = manifest?.license?.match(/^#\s*(.+)$/m)?.[1].trim();
      for (const s of title ? (manifest?.speakers ?? []) : []) found.set(s.uuid, title as string);
    }
    return (v: ListedVoice) => (v.uuid ? (found.get(v.uuid) ?? null) : null);
  };
  type Query = { accent_phrases: { moras: { text: string }[]; pause_mora: object | null }[] };
  const say = async (text: string, { speaker, speed }: { speaker: string; speed: number }) => {
    const query: Query = await (await post("/audio_query", { speaker, text })).json();
    Object.assign(query, { speedScale: speed, prePhonemeLength: 0.05, postPhonemeLength: 0.05, outputSamplingRate: RATE, outputStereo: false });
    const kana = query.accent_phrases.map((p) => p.moras.map((m) => m.text).join("") + (p.pause_mora ? "、" : "")).join("");
    return { wav: Buffer.from(await (await post("/synthesis", { speaker }, query)).arrayBuffer()), kana };
  };
  /** 1秒に話す拍の数 */
  const pace = async (voice: { speaker: string; speed: number }, texts = PACE_TEXTS) => {
    let said = 0;
    let sec = 0;
    for (const text of texts) {
      said += beats(text);
      sec += wavSeconds((await say(text, voice)).wav);
    }
    return Number((said / sec).toFixed(2));
  };
  return { url, identity, name, voices, licenses, say, pace };
};
