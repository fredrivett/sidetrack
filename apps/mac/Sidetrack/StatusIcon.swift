import AppKit

/// The menu bar item's image: Sidetrack's S, the logo's five bars
/// (public/icons/mark.svg, which a test keeps these in step with), as a
/// template image, so the menu bar tints it for light and dark and for its
/// highlight.
nonisolated enum StatusIcon {
    /// The logo's bars, in its SVG's units.
    static let bars: [CGRect] = [
        CGRect(x: 144, y: 96, width: 256, height: 48),
        CGRect(x: 112, y: 160, width: 128, height: 48),
        CGRect(x: 128, y: 224, width: 256, height: 48),
        CGRect(x: 272, y: 288, width: 128, height: 48),
        CGRect(x: 112, y: 352, width: 256, height: 48),
    ]
    /// The bars' corner radius, in the same units.
    static let cornerRadius: CGFloat = 12
    /// The logo's viewBox, which the bars fill.
    static let viewBox = CGRect(x: 112, y: 96, width: 288, height: 304)

    /// The image's size, square like the status item (`squareLength`), and
    /// the glyph's height in it: about the size of the system's own symbols,
    /// with even margins round it.
    static let size = CGSize(width: 18, height: 18)
    static let glyphHeight: CGFloat = 16

    /// Where the glyph sits in the image: centred, `glyphHeight` tall.
    static var glyphRect: CGRect {
        let scale = glyphHeight / viewBox.height
        let width = viewBox.width * scale
        return CGRect(x: (size.width - width) / 2, y: (size.height - glyphHeight) / 2, width: width, height: glyphHeight)
    }

    static func image() -> NSImage {
        let glyph = glyphRect
        let scale = glyph.height / viewBox.height
        // Flipped, so the SVG's y-down coordinates draw as they are.
        let image = NSImage(size: size, flipped: true) { _ in
            NSColor.black.setFill()
            for bar in bars {
                let rect = CGRect(
                    x: glyph.minX + (bar.minX - viewBox.minX) * scale,
                    y: glyph.minY + (bar.minY - viewBox.minY) * scale,
                    width: bar.width * scale,
                    height: bar.height * scale
                )
                NSBezierPath(roundedRect: rect, xRadius: cornerRadius * scale, yRadius: cornerRadius * scale).fill()
            }
            return true
        }
        image.isTemplate = true
        image.accessibilityDescription = "Sidetrack"
        return image
    }
}
