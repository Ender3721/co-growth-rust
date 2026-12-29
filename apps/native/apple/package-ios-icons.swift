// Standard icon packing for actool. The original project logo stays in its
// web asset directory, and the generated slots are excluded from source control.
import Foundation
import ImageIO
import CoreGraphics
import UniformTypeIdentifiers

let original = URL(fileURLWithPath: CommandLine.arguments[1])
let catalog = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
guard let data = CGImageSourceCreateWithURL(original as CFURL, nil),
      let mark = CGImageSourceCreateImageAtIndex(data, 0, nil),
      let rgb = CGColorSpace(name: CGColorSpace.sRGB) else {
    fatalError("Cannot load the project logo")
}

func icon(size: Int, opaque: Bool, output: String) {
    let alpha: CGImageAlphaInfo = opaque ? .noneSkipLast : .premultipliedLast
    guard let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                                  bytesPerRow: size * 4, space: rgb, bitmapInfo: alpha.rawValue) else {
        fatalError("Cannot initialize application icon slot")
    }
    let side = CGFloat(size)
    if opaque {
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: side, height: side))
    }
    context.interpolationQuality = .high
    let scale = side * (opaque ? 0.74 : 1.0) / CGFloat(max(mark.width, mark.height))
    let width = CGFloat(mark.width) * scale, height = CGFloat(mark.height) * scale
    context.draw(mark, in: CGRect(x: (side - width)/2, y: (side - height)/2, width: width, height: height))
    let file = catalog.appendingPathComponent(output)
    guard let raster = context.makeImage(),
          let dest = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        fatalError("Cannot prepare application icon")
    }
    CGImageDestinationAddImage(dest, raster, nil)
    precondition(CGImageDestinationFinalize(dest))
}

icon(size: 1024, opaque: true, output: "AppIcon.appiconset/AppIcon.png")
for scale in 1...3 {
    icon(size: 76 * scale, opaque: false, output: "Brand.imageset/Brand\(scale).png")
}
