import CoreImage
import Foundation
import ImageIO

// The selfie sampling on iOS, free of ExpoModulesCore like GarmentAdjuster.swift: ImageIO's bounded decode,
// Core Image renders each region into a buffer its own size, and the same rules as Android's ColorSample.kt.

/** The mean of each channel (0–255, encoded sRGB) over `pixels` usable pixels; all zero when none was usable. */
struct SampleMean: Equatable {
  let red: Double
  let green: Double
  let blue: Double
  let pixels: Int
}

enum ColorSampler {
  // A selfie's regions are averaged, so a few hundred pixels across are plenty, whatever the photo's size.
  static let decodeSide = 512
  private static let minAlpha = 16
  private static let blown = 250
  private static let nearBlack = 16

  /** The mean color of each rect (fractions of the upright photo), in order. */
  static func average(uri: String, rects: [CGRect]) throws -> [SampleMean] {
    guard let url = localFileURL(uri) else { throw AdjustError.invalidUri(uri) }
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else { throw AdjustError.unreadable(uri) }
    let image = try PhotoOutput.decode(source, maxSide: decodeSide, uri: uri)
    let ciImage = CIImage(cgImage: image)
    guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) else { throw AdjustError.encoding }
    let width = Double(image.width)
    let height = Double(image.height)
    return rects.map { rect in
      // The same whole-pixel region as CropMath.pixelRegion, at least 1 px, inside the image.
      let left = min(max(0, (rect.minX * width).rounded()), width - 1)
      let top = min(max(0, (rect.minY * height).rounded()), height - 1)
      let right = min(max(left + 1, (rect.maxX * width).rounded()), width)
      let bottom = min(max(top + 1, (rect.maxY * height).rounded()), height)
      let regionWidth = Int(right - left)
      let regionHeight = Int(bottom - top)
      var buffer = [UInt8](repeating: 0, count: regionWidth * regionHeight * 4)
      // Core Image's origin is the bottom left; the rect's top is measured from the top.
      let bounds = CGRect(x: left, y: height - bottom, width: Double(regionWidth), height: Double(regionHeight))
      PhotoOutput.context.render(
        ciImage, toBitmap: &buffer, rowBytes: regionWidth * 4, bounds: bounds, format: .RGBA8, colorSpace: colorSpace)
      return mean(rgba: buffer)
    }
  }

  /** The mean of the RGBA pixels that are opaque enough and neither blown nor near black, as in ColorSample.kt. */
  static func mean(rgba: [UInt8]) -> SampleMean {
    var sums = (red: 0, green: 0, blue: 0)
    var count = 0
    var index = 0
    while index + 3 < rgba.count {
      let r = Int(rgba[index])
      let g = Int(rgba[index + 1])
      let b = Int(rgba[index + 2])
      let a = Int(rgba[index + 3])
      index += 4
      if a < minAlpha { continue }
      if r >= blown && g >= blown && b >= blown { continue }
      if r < nearBlack && g < nearBlack && b < nearBlack { continue }
      sums.red += r
      sums.green += g
      sums.blue += b
      count += 1
    }
    if count == 0 { return SampleMean(red: 0, green: 0, blue: 0, pixels: 0) }
    let n = Double(count)
    return SampleMean(red: Double(sums.red) / n, green: Double(sums.green) / n, blue: Double(sums.blue) / n, pixels: count)
  }
}
