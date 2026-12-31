import type { EvalPolicy } from "../types";
import { atlasParade } from "./expense-atlas-parade";
import { cobaltFreight } from "./expense-cobalt-freight";
import { harrowgateCouncil } from "./expense-harrowgate-council";
import { lumenDental } from "./expense-lumen-dental";
import { pinecrestInstitute } from "./expense-pinecrest-institute";
import { brindleBark } from "./store-brindle-bark";
import { fernhollowToys } from "./store-fernhollow-toys";
import { kestrelCycles } from "./store-kestrel-cycles";
import { mossMortar } from "./store-moss-mortar";
import { orbitAudio } from "./store-orbit-audio";
import { quillmark } from "./store-quillmark";
import { saltmarshOutdoor } from "./store-saltmarsh-outdoor";

/** Held-out synthetic policies, written without reference to the system under test. Three are tight controls. */
export const HOLDOUT: readonly EvalPolicy[] = [
  brindleBark,
  kestrelCycles,
  mossMortar,
  quillmark,
  orbitAudio,
  fernhollowToys,
  saltmarshOutdoor,
  cobaltFreight,
  harrowgateCouncil,
  pinecrestInstitute,
  lumenDental,
  atlasParade,
];
