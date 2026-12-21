import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Byte classification table:
//   0..9   -> digit value
//   10..35 -> letter value (A=10 .. Z=35); lowercase a-z folds to the same value
//   254    -> space U+0020 (stripped)
//   255    -> any other byte (invalid in every checked position)
const lut = new Uint8Array(256).fill(255);
lut[32] = 254;
for (let i = 0; i < 10; i++) lut[48 + i] = i;
for (let i = 0; i < 26; i++) {
    lut[65 + i] = 10 + i;
    lut[97 + i] = 10 + i;
}

mkdirSync(outputDir, { recursive: true });

for (const name of readdirSync(inputDir)) {
    if (!name.endsWith('.in')) continue;

    const data = readFileSync(join(inputDir, name));
    const dataLen = data.length;

    // One answer line is at most "CC INVALID\n" = 11 bytes. Start with one
    // byte of output capacity per input byte (enough for normal IBAN tests)
    // and grow only if a file is dominated by very short lines.
    let out = Buffer.allocUnsafe(Math.max(dataLen, 256));
    let op = 0;
    let pos = 0;

    while (pos < dataLen) {
        let p = pos;
        let cc0 = 88; // 'X'
        let cc1 = 88; // 'X'
        let ok = false;

        line: {
            // First character: must be an ASCII letter (spaces stripped).
            while (p < dataLen && data[p] === 32) p++;
            if (p >= dataLen || data[p] === 10) break line;
            const v0 = lut[data[p++]];
            if (v0 < 10 || v0 > 35) break line;

            // Second character: must be an ASCII letter too.
            while (p < dataLen && data[p] === 32) p++;
            if (p >= dataLen || data[p] === 10) break line;
            const v1 = lut[data[p++]];
            if (v1 < 10 || v1 > 35) break line;

            cc0 = v0 + 55;
            cc1 = v1 + 55;

            // Third and fourth characters: check digits, must be ASCII digits.
            while (p < dataLen && data[p] === 32) p++;
            if (p >= dataLen || data[p] === 10) break line;
            const d2 = lut[data[p++]];
            if (d2 > 9) break line;

            while (p < dataLen && data[p] === 32) p++;
            if (p >= dataLen || data[p] === 10) break line;
            const d3 = lut[data[p++]];
            if (d3 > 9) break line;

            // Remaining characters: count them ignoring spaces, validate them,
            // and fold their numeric value modulo 97. The running value is
            // reduced only when it grows past 10^7, keeping it a small exact
            // integer while avoiding a % 97 on every byte.
            let rem = 0;
            let n = 0;
            let bad = false;
            while (p < dataLen) {
                const b = data[p];
                if (b === 10) break;
                p++;
                const c = lut[b];
                if (c > 35) {
                    if (c === 254) continue; // space
                    bad = true; // punctuation, non-ASCII, control byte
                    break;
                }
                n++;
                if (n > 30) {
                    bad = true; // total length above 34
                    break;
                }
                if (c < 10) rem = rem * 10 + c;
                else rem = rem * 100 + c;
                if (rem > 10000000) rem %= 97;
            }

            // 4 leading characters + n must be 15..34, so n must be 11..30.
            if (!bad && n >= 11) {
                rem %= 97;
                // Move the first four characters to the end: CC letters then
                // the two check digits. The whole tail fits safely below 2^53.
                rem = ((((rem * 100 + v0) * 100 + v1) * 10 + d2) * 10 + d3) % 97;
                if (rem === 1) ok = true;
            }
        }

        // On early exits, skip whatever remains of this line up to its LF.
        if (p < dataLen && data[p] !== 10) {
            while (p < dataLen && data[p] !== 10) p++;
        }

        if (op + 11 > out.length) {
            const grown = Buffer.allocUnsafe(out.length * 2);
            out.copy(grown, 0, 0, op);
            out = grown;
        }

        out[op] = cc0;
        out[op + 1] = cc1;
        out[op + 2] = 32;
        if (ok) {
            out[op + 3] = 86; // V
            out[op + 4] = 65; // A
            out[op + 5] = 76; // L
            out[op + 6] = 73; // I
            out[op + 7] = 68; // D
            out[op + 8] = 10; // LF
            op += 9;
        } else {
            out[op + 3] = 73; // I
            out[op + 4] = 78; // N
            out[op + 5] = 86; // V
            out[op + 6] = 65; // A
            out[op + 7] = 76; // L
            out[op + 8] = 73; // I
            out[op + 9] = 68; // D
            out[op + 10] = 10; // LF
            op += 11;
        }

        pos = p + 1;
    }

    const outName = name.slice(0, -3) + '.out';
    writeFileSync(join(outputDir, outName), out.subarray(0, op));
}
