/**
 * Work out a feature's category (resistance, origin, ...) from its type and names, for features
 * that come from a file and so were never classified by the detector. This is what lets every
 * antibiotic resistance gene, however a file labels it, share one filter entry and one color family.
 * @module core/category
 */

// "AmpR", "KanR/NeoR", "CmR", "beta-lactamase", "aminoglycoside 3'-phosphotransferase",
// "tetracycline resistance gene", "neomycin phosphotransferase".
const RESISTANCE_TEXT =
  /resistance|lactamase|aminoglycoside|(^|[^a-z0-9])(amp|kan|neo|cm|cam|hyg|puro|bsd|zeo|spec|strep|gent|bleo|blast)r($|[^a-z0-9])|(neomycin|kanamycin|ampicillin|chloramphenicol|tetracycline|hygromycin|puromycin|blasticidin|zeocin|spectinomycin|streptomycin|gentamicin|erythromycin|bleomycin|phleomycin|nourseothricin|geneticin)[^.]*(transferase|deaminase)/i;
const RESISTANCE_GENE = /^(bla|nptii|npt|aada|aph|cat|hph|pac|ble|sh ?ble|bsd)$/i;
// A cleavage site ("TEV site", "PreScission cleavage"), not the protease gene itself.
const PROTEASE_SITE =
  /\btev\b|tobacco etch|\b3c\b|prescission|rhinovirus|\btvmv\b|thrombin|factor ?xa|\bfxa\b|enterokinase|enteropeptidase|\bek\b|caspase|furin|sortase/i;
// A promoter or terminator that merely drives or ends a resistance gene is not one.
const NOT_THE_GENE = /promoter|terminator|enhancer|poly\(?a|signal|repressor/i;
// "ori", "pUC ori", "f1 ori", "oriT", "origin of replication"
const ORIGIN_TEXT = /(^|[^a-z0-9])ori[tv]?($|[^a-z0-9])|origin of (replication|transfer)/i;

/** Types a resistance gene can have in a file (SnapGene exports CDS, older files misc_feature). */
const RESISTANCE_TYPES = new Set(['CDS', 'gene', 'misc_feature']);
/** Types whose own name is enough to tell an origin (a `rep_origin` is already one by type). */
const ORIGIN_TYPES = new Set(['misc_feature', 'misc_recomb', 'regulatory', 'source_feature']);

/**
 * @param {{ type: string, name?: string, qualifiers?: Object<string,string> }} feature
 * @returns {'resistance'|'origin'|undefined}
 */
export function infer_category({ type, name = '', qualifiers = {} }) {
  const names = [name, qualifiers.label, qualifiers.gene, qualifiers.standard_name].filter(Boolean);
  const text = [...names, qualifiers.product, qualifiers.note].filter(Boolean).join(' ');
  if (
    RESISTANCE_TYPES.has(type) &&
    !NOT_THE_GENE.test(names.join(' ')) &&
    (RESISTANCE_TEXT.test(text) || names.some((n) => RESISTANCE_GENE.test(n.trim())))
  )
    return 'resistance';
  if (ORIGIN_TYPES.has(type) && ORIGIN_TEXT.test(names.join(' '))) return 'origin';
  // A file that labels "TEV site" (not the TEV protease gene) is a cleavage site.
  if (/site|cleavage/i.test(names.join(' ')) && PROTEASE_SITE.test(text)) return 'protease';
  return undefined;
}
