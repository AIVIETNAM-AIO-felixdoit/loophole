import type { EvalPolicy } from "../types";
import { bitloomSoftware } from "./expense-bitloom-software";
import { hartwellUniversity } from "./expense-hartwell-university";
import { northwindAdvisory } from "./expense-northwind-advisory";
import { openFieldTrust } from "./expense-open-field-trust";
import { ridgelineSurveying } from "./expense-ridgeline-surveying";
import { hearthGrain } from "./store-hearth-grain";
import { linenLoom } from "./store-linen-loom";
import { littleLantern } from "./store-little-lantern";
import { petalBeauty } from "./store-petal-beauty";
import { quireBooks } from "./store-quire-books";
import { summitOutfitters } from "./store-summit-outfitters";
import { voltBay } from "./store-voltbay";

/** Synthetic policies with planted holes. Two are tight controls with no hole. */
export const EVAL_POLICIES: readonly EvalPolicy[] = [
  linenLoom,
  voltBay,
  hearthGrain,
  summitOutfitters,
  petalBeauty,
  quireBooks,
  littleLantern,
  northwindAdvisory,
  openFieldTrust,
  ridgelineSurveying,
  hartwellUniversity,
  bitloomSoftware,
];
