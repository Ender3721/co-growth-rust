// Package the same product mark used on iOS and on the web. The iconset
// lives in Xcode's intermediate directory, never in the source tree.
import Foundation
import ImageIO
import CoreGraphics
import UniformTypeIdentifiers

let input = URL(fileURLWithPath: CommandLine.arguments[1])
let directory = URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
guard let source = CGImageSourceCreateWithURL(input as CFURL, nil),
      let logo = CGImageSourceCreateImageAtIndex(source, 0, nil),
      let rgb = CGColorSpace(name: CGColorSpace.sRGB) else {
    fatalError("Unable to load the project logo")
}
try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = points * scale
        let side = CGFloat(pixels)
        guard let context = CGContext(data: nil, width: pixels, height: pixels, bitsPerComponent: 8,
                bytesPerRow: pixels * 4, space: rgb, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { fatalError("Unable to initialize a Mac icon slot") }
        context.scaleBy(x: side / 1024, y: side / 1024)
        let plate = CGPath(roundedRect: CGRect(x: 100, y: 100, width: 824, height: 824),
                           cornerWidth: 185, cornerHeight: 185, transform: nil)
        context.saveGState()
        context.setShadow(offset: CGSize(width: 0, height: -12 * side / 1024),
                          blur: 26 * side / 1024, color: CGColor(gray: 0, alpha: 0.22))
        context.addPath(plate)
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fillPath()
        context.restoreGState()
        let ratio = CGFloat(602) / CGFloat(max(logo.width, logo.height))
        let width = CGFloat(logo.width) * ratio, height = CGFloat(logo.height) * ratio
        context.interpolationQuality = .high
        context.draw(logo, in: CGRect(x: (1024 - width) / 2, y: (1024 - height) / 2, width: width, height: height))
        let suffix = scale == 2 ? "@2x" : ""
        let file = directory.appendingPathComponent("icon_\(points)x\(points)\(suffix).png")
        guard let image = context.makeImage(),
              let output = CGImageDestinationCreateWithURL(file as CFURL, UTType.png.identifier as CFString, 1, nil)
        else { fatalError("Unable to create a Mac icon slot") }
        CGImageDestinationAddImage(output, image, nil)
        guard CGImageDestinationFinalize(output) else { fatalError("Unable to package the Mac icon") }
    }
}
