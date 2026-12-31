/**
 * The step types a person can add (docs/automatizaciones.md AU-69), those beside `CATALOGUE` included: what the
 * editor's panel lists and what «Pedir a Boni» may propose (AU-141) are one list, so Boni proposes no step that could
 * not be added by hand.
 */
import { READER_TYPES } from "./ai.ts";
import { BONI_TRIGGERS, MAIL_REPLY_TYPE } from "./boni.ts";
import { BATCH_TYPE, CALL_TYPE, FAILURE_TYPE, RETURN_TYPE, WAIT_TYPE } from "./calls.ts";
import { CATALOGUE, type StepTypeSpec, specOf } from "./catalogue.ts";
import { CHANGE_TYPE, UPLOAD_TYPE } from "./changes.ts";
import { AGENT_TYPE, CODE_TYPE } from "./code.ts";
import { PAGE_ACTS } from "./pageActs.ts";
import { PEOPLE_TYPES } from "./people.ts";
import { SITUATION_TYPE } from "./situation.ts";
import { SITUATION_SET_TYPE } from "./situationSet.ts";
import { WEB_TYPE } from "./web.ts";

/**
 * The types the engine runs that are not in `CATALOGUE` yet (code.ts says why), each at the end of its category:
 * «Código» under «Transformar» (AU-30), the «Agente» (AU-50) and the four that read a text (AU-57) under «Usar IA»,
 * «Consultar una web» under «Datos» (web.ts), the three that talk to the owner under
 * «Preguntar o avisar» (AU-69), the ones that work with a page (AU-134, AU-139), the four of calls.ts under «Decidir el
 * camino» (AU-112, AU-119) and the triggers «Falla una automatización» (AU-118), «Cuando cambia una colección» (AU-113)
 * «Al subir un archivo» (AU-117) and «Cuando empieza o acaba una situación» (D-127). Of Boni's (boni.ts), the two that any
 * automation of his may have: «Llega un correo» (AU-220) and «Preparar respuesta» (IN-25).
 */
export const BESIDE_CATALOGUE: readonly StepTypeSpec[] = [
  CODE_TYPE,
  AGENT_TYPE,
  ...Object.keys(READER_TYPES),
  ...PEOPLE_TYPES,
  MAIL_REPLY_TYPE,
  ...Object.keys(PAGE_ACTS),
  WAIT_TYPE,
  BATCH_TYPE,
  CALL_TYPE,
  RETURN_TYPE,
  CHANGE_TYPE,
  UPLOAD_TYPE,
  SITUATION_TYPE,
  SITUATION_SET_TYPE,
  FAILURE_TYPE,
  BONI_TRIGGERS.mail,
  WEB_TYPE,
].map((type) => specOf(type) as StepTypeSpec);

/** Every type that can be added, in the panel's order inside each category. */
export const OFFERED: readonly StepTypeSpec[] = [...CATALOGUE, ...BESIDE_CATALOGUE];

/** The ones of a mailbox: offered only to who has one connected. */
export const MAIL_TYPES: readonly string[] = [BONI_TRIGGERS.mail, MAIL_REPLY_TYPE];
