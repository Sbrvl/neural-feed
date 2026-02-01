//! The menu bar icon: eight solid segments round a centre dot, as in the design board. Today's
//! active share fills them clockwise from 12; the rest stay as faint outlines. Drawn here as a
//! template image (black with alpha), so macOS tints it for light, dark and highlighted menu bars.

use std::f64::consts::TAU;

/// 18 pt at 2x.
pub const SIZE: u32 = 36;
pub const SEGMENTS: usize = 8;
/// Geometry in pixels at 2x: the board's 18-unit glyph scaled by 2.
const CENTRE: f64 = 18.0;
const INNER: f64 = 8.0;
const OUTER: f64 = 16.0;
const DOT: f64 = 3.5;
/// Half the outline's width, and the angular gap at each end of a segment.
const HALF_STROKE: f64 = 0.75;
const GAP: f64 = 0.12;
const OUTLINE_ALPHA: f64 = 0.5;
/// Samples per pixel side, for anti-aliasing.
const SUPER: u32 = 4;

/// How many segments a share fills; none without a share.
pub fn filled(share: Option<f64>) -> usize {
    // A share is 0 to 1, so the product is 0 to 8.
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "clamped to 0..=8"
    )]
    share.map_or(0, |share| (share.clamp(0.0, 1.0) * 8.0).round() as usize)
}

/// Coverage of one point: 1 inside a filled segment or the dot, OUTLINE_ALPHA on an empty
/// segment's outline, else 0.
fn coverage(x: f64, y: f64, filled: usize) -> f64 {
    let (dx, dy) = (x - CENTRE, y - CENTRE);
    let r = dx.hypot(dy);
    if r <= DOT {
        return 1.0;
    }
    // Clockwise from 12 o'clock, as d3's arc.
    let angle = dx.atan2(-dy).rem_euclid(TAU);
    let step = TAU / 8.0;
    #[expect(
        clippy::cast_possible_truncation,
        clippy::cast_sign_loss,
        reason = "angle / step is 0 to 8"
    )]
    let segment = ((angle / step) as usize).min(SEGMENTS - 1);
    #[expect(clippy::cast_precision_loss, reason = "a segment index is tiny")]
    let (start, end) = (
        segment as f64 * step + GAP,
        (segment as f64 + 1.0) * step - GAP,
    );
    let inside = |grow: f64| {
        let turn = grow / r.max(1.0);
        (INNER - grow..=OUTER + grow).contains(&r) && (start - turn..=end + turn).contains(&angle)
    };
    if segment < filled {
        f64::from(u8::from(inside(0.0)))
    } else if inside(HALF_STROKE) && !inside(-HALF_STROKE) {
        OUTLINE_ALPHA
    } else {
        0.0
    }
}

/// RGBA pixels, SIZE by SIZE, black with the glyph in the alpha channel.
pub fn render(filled: usize) -> Vec<u8> {
    let mut rgba = Vec::with_capacity((SIZE * SIZE * 4) as usize);
    for py in 0..SIZE {
        for px in 0..SIZE {
            let mut sum = 0.0;
            for sy in 0..SUPER {
                for sx in 0..SUPER {
                    let x = f64::from(px) + (f64::from(sx) + 0.5) / f64::from(SUPER);
                    let y = f64::from(py) + (f64::from(sy) + 0.5) / f64::from(SUPER);
                    sum += coverage(x, y, filled);
                }
            }
            let alpha = sum / f64::from(SUPER * SUPER);
            #[expect(
                clippy::cast_possible_truncation,
                clippy::cast_sign_loss,
                reason = "alpha is 0 to 1"
            )]
            rgba.extend_from_slice(&[0, 0, 0, (alpha * 255.0).round() as u8]);
        }
    }
    rgba
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alpha(image: &[u8], x: u32, y: u32) -> u8 {
        image[((y * SIZE + x) * 4 + 3) as usize]
    }

    #[test]
    fn shares_fill_whole_segments() {
        assert_eq!(filled(None), 0);
        assert_eq!(filled(Some(0.0)), 0);
        assert_eq!(filled(Some(0.6)), 5);
        assert_eq!(filled(Some(1.4)), 8);
    }

    #[test]
    fn filled_segments_are_solid_and_empty_ones_outlined() {
        // The middle of the first segment (22.5 degrees, radius 12) and the centre dot.
        let full = render(8);
        assert_eq!(full.len(), (SIZE * SIZE * 4) as usize);
        assert_eq!(alpha(&full, 22, 6), 255);
        assert_eq!(alpha(&full, 18, 18), 255);
        let empty = render(0);
        assert_eq!(alpha(&empty, 22, 6), 0, "inside an outline is clear");
        assert_eq!(alpha(&empty, 18, 18), 255);
        assert!(empty.iter().skip(3).step_by(4).any(|&a| a > 0 && a < 255));
        // Straight up from the centre is the gap between the last and first segments.
        assert_eq!(alpha(&full, 17, 5), 0);
        // Corners are always clear.
        assert_eq!(alpha(&full, 0, 0), 0);
    }
}
