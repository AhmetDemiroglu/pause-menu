/**
 * Giris ekraninin kayan kapaklari: web'deki kapak duvarinin (cover-wall-games.json) IGDB kapakli en bilinen
 * 35 oyunu, 5 sutun x 7. Kapaklar IGDB CDN'inden iner (264 px, ~25 KB).
 */
const COVER_IDS = [
  'co4jni',
  'co3byy',
  'co3wls',
  'coaih8',
  'co2crj',
  'co670h',
  'coa93h',
  'co62ao',
  'co3p5n',
  'co213p',
  'co6bo0',
  'co2e1l',
  'co2lbd',
  'co2gvu',
  'co1mxf',
  'co2255',
  'co1rba',
  'co65ac',
  'co2a23',
  'co93cr',
  'co8fu7',
  'co1r77',
  'co1tmu',
  'co39vc',
  'co1wyy',
  'co1vcf',
  'co1rs4',
  'co5w0w',
  'co1sfj',
  'co1nic',
  'co1q1f',
  'co3p2d',
  'co1r7h',
  'co5ziw',
  'co2evj',
];

export const AUTH_COVERS = COVER_IDS.map((id) => `https://images.igdb.com/igdb/image/upload/t_cover_big/${id}.jpg`);
