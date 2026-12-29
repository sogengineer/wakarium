import { registerRoot } from "remotion";
import voice from "../../../public/voice/sample/manifest.json";
import { filmRoot } from "../../parts/FilmRoot";
import script from "./design.json";
import { figures } from "./figures";

registerRoot(filmRoot({ script, voice, voiceDir: "voice/sample", figures }));
