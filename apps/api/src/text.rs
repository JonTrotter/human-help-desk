//! Text checks shared by more than one module (issue #242).

/// Unicode 16.0's format characters (general category `Cf`), as inclusive ranges: zero-width spaces and joiners,
/// bidi marks, embeddings, overrides and isolates, the BOM, invisible operators, tags and the like (issue #239).
const FORMAT_CHARS: &[(char, char)] = &[
    ('\u{00AD}', '\u{00AD}'),
    ('\u{0600}', '\u{0605}'),
    ('\u{061C}', '\u{061C}'),
    ('\u{06DD}', '\u{06DD}'),
    ('\u{070F}', '\u{070F}'),
    ('\u{0890}', '\u{0891}'),
    ('\u{08E2}', '\u{08E2}'),
    ('\u{180E}', '\u{180E}'),
    ('\u{200B}', '\u{200F}'),
    ('\u{202A}', '\u{202E}'),
    ('\u{2060}', '\u{2064}'),
    ('\u{2066}', '\u{206F}'),
    ('\u{FEFF}', '\u{FEFF}'),
    ('\u{FFF9}', '\u{FFFB}'),
    ('\u{110BD}', '\u{110BD}'),
    ('\u{110CD}', '\u{110CD}'),
    ('\u{13430}', '\u{1343F}'),
    ('\u{1BCA0}', '\u{1BCA3}'),
    ('\u{1D173}', '\u{1D17A}'),
    ('\u{E0001}', '\u{E0001}'),
    ('\u{E0020}', '\u{E007F}'),
];

/// Other scalars that draw as nothing or as a blank but aren't `Cf` or whitespace: the combining grapheme joiner,
/// Khmer's inherent vowels, Mongolian's variation selectors, the Hangul fillers, the blank braille pattern and the
/// variation selectors, which can also carry hidden bytes ("emoji smuggling"). With `FORMAT_CHARS` this covers all of
/// Unicode's `Default_Ignorable_Code_Point`, reserved ones included (U+2065, U+FFF0–FFF8, U+E0000–E0FFF), since
/// renderers draw those as nothing too.
const INVISIBLE_CHARS: &[(char, char)] = &[
    ('\u{034F}', '\u{034F}'),
    ('\u{115F}', '\u{1160}'),
    ('\u{17B4}', '\u{17B5}'),
    ('\u{180B}', '\u{180D}'),
    ('\u{180F}', '\u{180F}'),
    ('\u{2065}', '\u{2065}'),
    ('\u{2800}', '\u{2800}'),
    ('\u{3164}', '\u{3164}'),
    ('\u{FE00}', '\u{FE0F}'),
    ('\u{FFA0}', '\u{FFA0}'),
    ('\u{FFF0}', '\u{FFF8}'),
    ('\u{E0000}', '\u{E0FFF}'),
];

fn in_table(table: &[(char, char)], c: char) -> bool {
    table.iter().any(|&(lo, hi)| (lo..=hi).contains(&c))
}

/// True for a scalar a reader can't see: a format character (`Cf`) or any other default-ignorable or blank one.
/// It can split a word, link or handle past a literal check, reorder what a reader sees, or carry hidden bytes.
/// Used by the chat's article fold (AC-010-53) and the ticket generator's checks (AC-006-62).
pub fn is_invisible(c: char) -> bool {
    in_table(FORMAT_CHARS, c) || in_table(INVISIBLE_CHARS, c)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ac_010_53_ac_006_62_every_range_end_is_invisible() {
        for &(lo, hi) in FORMAT_CHARS.iter().chain(INVISIBLE_CHARS) {
            assert!(lo <= hi, "{lo:?}..={hi:?}");
            assert!(is_invisible(lo) && is_invisible(hi), "{lo:?}..={hi:?}");
        }
        // The second table holds no `Cf` scalar and no whitespace, so the two tables mean what they say.
        for &(lo, _) in INVISIBLE_CHARS {
            assert!(!in_table(FORMAT_CHARS, lo) && !lo.is_whitespace(), "{lo:?}");
        }
        // Inside a range, not just its ends: a ZWJ, a tag letter, a variation selector, a reserved plane-14 scalar.
        for c in ['\u{200D}', '\u{E0041}', '\u{FE0F}', '\u{E0169}', '\u{E0080}', '\u{E01F0}', '\u{FFF4}'] {
            assert!(is_invisible(c), "{c:?}");
        }
    }

    #[test]
    fn ac_010_53_ac_006_62_neighbours_are_not_invisible() {
        // Spaces, punctuation and letters next to the ranges are visible (or ordinary whitespace) and stay.
        let neighbours = concat!(
            "\u{00AC}\u{00AE}\u{034E}\u{0350}\u{05FF}\u{0606}\u{115E}\u{1161}\u{17B3}\u{17B6}\u{180A}\u{1810}",
            "\u{200A}\u{2010}\u{2029}\u{202F}\u{205F}\u{2070}\u{27FF}\u{2801}\u{3163}\u{3165}\u{FDFF}\u{FE10}",
            "\u{FEFE}\u{FF00}\u{FF9F}\u{FFA1}\u{FFEF}\u{FFFC}\u{DFFFF}\u{E1000} aé界🙂",
        );
        for c in neighbours.chars() {
            assert!(!is_invisible(c), "{c:?}");
        }
    }
}
