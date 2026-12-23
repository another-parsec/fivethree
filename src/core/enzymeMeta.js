/**
 * Conditions published by New England Biolabs for the enzymes this viewer knows.
 *
 * Heat inactivation and the 20 minute hold are from NEB's heat-inactivation table.
 * Incubation temperature is from the NEBuffer performance chart. Methylation is from
 * NEB's Dam/Dcm/CpG chart: cleavage blocked or impaired when that methylation overlaps
 * the recognition site. Where NEB now lists only an HF or v2 enzyme (AgeI, BsrGI,
 * BstEII, EagI, KpnI, MfeI, MluI, NheI, NruI, PvuI, SacI, SbfI, SpeI, StyI, TaqI-v2,
 * BsaI-HF v2, BsmBI-v2), those published conditions are used.
 *
 * Methylation codes: `cpg` / `dam` / `dcm` are blocked; `-overlap` only when a methylase
 * site overlaps; `-some` only for some overlapping sequences; `-impaired` slows cleavage
 * rather than blocking it.
 * @module core/enzymeMeta
 */
import { capitalize } from './utils.js';

/** @typedef {{ heat: number|null, minutes: number|null, temp: number, methyl: string[] }} EnzymeConditions */

/** @type {Record<string, EnzymeConditions>} */
const CONDITIONS = {
  AatII: { heat: 80, minutes: 20, temp: 37, methyl: ['cpg'] },
  AccI: { heat: 80, minutes: 20, temp: 37, methyl: ['cpg-overlap'] },
  AflII: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  AgeI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  AluI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  ApaI: { heat: 65, minutes: 20, temp: 37, methyl: ['dcm-overlap', 'cpg-overlap'] },
  AscI: { heat: 80, minutes: 20, temp: 37, methyl: ['cpg'] },
  AseI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  AvaI: { heat: 80, minutes: 20, temp: 37, methyl: ['cpg'] },
  AvrII: { heat: null, minutes: null, temp: 37, methyl: [] },
  BamHI: { heat: null, minutes: null, temp: 37, methyl: [] },
  BanII: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  BclI: { heat: null, minutes: null, temp: 37, methyl: ['dam'] },
  BglII: { heat: null, minutes: null, temp: 37, methyl: [] },
  BsaHI: { heat: 80, minutes: 20, temp: 37, methyl: ['dcm-some', 'cpg'] },
  BsaI: { heat: 80, minutes: 20, temp: 37, methyl: ['dcm-impaired-some', 'cpg-some'] },
  BbsI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  BsiWI: { heat: 80, minutes: 20, temp: 55, methyl: ['cpg'] },
  BsmBI: { heat: 80, minutes: 20, temp: 55, methyl: ['cpg'] },
  BspEI: { heat: 80, minutes: 20, temp: 37, methyl: ['dam-overlap', 'cpg-impaired'] },
  BspHI: { heat: 80, minutes: 20, temp: 37, methyl: ['dam-impaired-overlap'] },
  BsrGI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  BstBI: { heat: null, minutes: null, temp: 65, methyl: ['cpg'] },
  BstEII: { heat: null, minutes: null, temp: 37, methyl: [] },
  ClaI: { heat: 65, minutes: 20, temp: 37, methyl: ['dam-overlap', 'cpg'] },
  DraI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  EagI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  EcoRI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg-some'] },
  EcoRV: { heat: 80, minutes: 20, temp: 37, methyl: ['cpg-impaired-some'] },
  FseI: { heat: 65, minutes: 20, temp: 37, methyl: ['dcm-impaired-some', 'cpg'] },
  HaeIII: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  HhaI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  HincII: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg-some'] },
  HindIII: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  HpaI: { heat: null, minutes: null, temp: 37, methyl: ['cpg-some'] },
  KasI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  KpnI: { heat: null, minutes: null, temp: 37, methyl: [] },
  MfeI: { heat: null, minutes: null, temp: 37, methyl: [] },
  MluI: { heat: null, minutes: null, temp: 37, methyl: ['cpg'] },
  MspI: { heat: null, minutes: null, temp: 37, methyl: [] },
  NaeI: { heat: null, minutes: null, temp: 37, methyl: ['cpg'] },
  NarI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  NcoI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  NdeI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  NheI: { heat: 80, minutes: 20, temp: 37, methyl: ['cpg-some'] },
  NotI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  NruI: { heat: null, minutes: null, temp: 37, methyl: ['dam-overlap', 'cpg'] },
  NsiI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  PacI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  PciI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  PmeI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg-some'] },
  PspOMI: { heat: 65, minutes: 20, temp: 37, methyl: ['dcm-impaired-some', 'cpg-overlap'] },
  PstI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  PvuI: { heat: null, minutes: null, temp: 37, methyl: ['cpg'] },
  PvuII: { heat: null, minutes: null, temp: 37, methyl: [] },
  SacI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg-some'] },
  SacII: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  SalI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  SapI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  SbfI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  ScaI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  SfiI: { heat: null, minutes: null, temp: 50, methyl: ['dcm-impaired-overlap', 'cpg-some'] },
  SgrAI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  SmaI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg'] },
  SnaBI: { heat: 80, minutes: 20, temp: 37, methyl: ['cpg'] },
  SpeI: { heat: 80, minutes: 20, temp: 37, methyl: [] },
  SphI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  StuI: { heat: null, minutes: null, temp: 37, methyl: ['dcm-overlap'] },
  StyI: { heat: 65, minutes: 20, temp: 37, methyl: [] },
  SwaI: { heat: 65, minutes: 20, temp: 25, methyl: [] },
  TaqI: { heat: null, minutes: null, temp: 65, methyl: ['dam-overlap'] },
  XbaI: { heat: 65, minutes: 20, temp: 37, methyl: ['dam-overlap'] },
  XhoI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg-impaired'] },
  XmaI: { heat: 65, minutes: 20, temp: 37, methyl: ['cpg-impaired'] },
};

const METHYL_TEXT = {
  cpg: 'blocked by CpG',
  'cpg-overlap': 'blocked by overlapping CpG',
  'cpg-some': 'blocked by some overlapping CpG',
  'cpg-impaired': 'impaired by CpG',
  'cpg-impaired-overlap': 'impaired by overlapping CpG',
  'cpg-impaired-some': 'impaired by some overlapping CpG',
  dam: 'blocked by Dam',
  'dam-overlap': 'blocked by overlapping Dam',
  'dam-impaired-overlap': 'impaired by overlapping Dam',
  'dcm-overlap': 'blocked by overlapping Dcm',
  'dcm-some': 'blocked by some overlapping Dcm',
  'dcm-impaired-overlap': 'impaired by overlapping Dcm',
  'dcm-impaired-some': 'impaired by some overlapping Dcm',
};

/** @param {string} name */
export function enzyme_conditions(name) {
  return CONDITIONS[name] ?? null;
}

/** "65°C, 20 min" or "Not heat inactivated". */
export function heat_label(conditions) {
  if (!conditions) return '';
  if (conditions.heat === null || conditions.heat === undefined) return 'Not heat inactivated';
  return `${conditions.heat}\u00b0C, ${conditions.minutes} min`;
}

/** Incubation temperature when it is not 37°C, plus methylation effects. */
export function enzyme_detail(conditions) {
  if (!conditions) return '';
  const parts = [];
  if (conditions.temp !== 37) parts.push(`Incubate at ${conditions.temp}\u00b0C`);
  const methyl = conditions.methyl.map((code) => METHYL_TEXT[code]).filter(Boolean);
  if (methyl.length) {
    const text = methyl.join(', ');
    parts.push(capitalize(text));
  }
  return parts.join('. ');
}
