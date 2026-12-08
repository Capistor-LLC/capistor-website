// Run before preparing a PCB delivery. Use the same output for the paid STEP and preview.
import {execFileSync} from "node:child_process";
import {existsSync} from "node:fs";
import {resolve} from "node:path";
const [board,out]=process.argv.slice(2);
if(!board?.endsWith(".kicad_pcb") || !out?.endsWith(".step") || existsSync(out))
  throw Error("Supply a KiCad PCB and a new .step output path.");
const mac="/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli";
const cli=process.env.KICAD_CLI || (existsSync(mac)?mac:"kicad-cli");
execFileSync(cli,["pcb","export","step","--no-dnp","--include-pads","--include-soldermask","--include-silkscreen","--subst-models","-o",resolve(out),resolve(board)],{stdio:"inherit"});
