import { sql } from 'drizzle-orm';

const json = "CONCAT('[',JSON_QUOTE(COALESCE(v.title,'')),',',JSON_QUOTE(COALESCE(v.description,'')),']')";
// MariaDB JSON_QUOTE uses uppercase hex for these controls. JSON.stringify uses lowercase.
// Only enter the replacement path for a raw control byte, never for literal escape text.
const controls = ['0B', '0E', '0F', '1A', '1B', '1C', '1D', '1E', '1F'];
const pattern = `0x5B${controls.join('')}5D`; // Binary character class [ ... ].

// Equal-length sentinels avoid shifting suffixes. Raw 0x01 cannot occur in
// JSON_QUOTE output, so literal \u000B and longer slash runs survive.
const protectedJson = `REPLACE(${json},0x5C5C,0x0101)`;
const normalized = controls.reduce((expr, code) =>
    `REPLACE(${expr},CONCAT(0x5C,'u00${code}'),CONCAT(0x5C,'u00${code.toLowerCase()}'))`, protectedJson);

// A binary class covering 0x00–0x1F, double quote and backslash. None of
// these bytes can occur inside a multibyte UTF-8 code point.
const text = "BINARY CONCAT_WS('',v.title,v.description)";
const plain = `CONCAT('["',COALESCE(v.title,''),'","',COALESCE(v.description,''),'"]')`;

/** Static SQL shared by the Drizzle reader and the mysql2 recent-candidate scan. */
export const VIDEO_TEXT_DIGEST_SQL = `SHA2(CASE
    WHEN ${text} NOT REGEXP 0x5B002D1F225C5C5D THEN ${plain}
    WHEN ${text} REGEXP ${pattern} THEN REPLACE(${normalized},0x0101,0x5C5C)
    ELSE ${json} END,256)`;
export function videoTextDigest() {
    return sql.raw(VIDEO_TEXT_DIGEST_SQL);
}
