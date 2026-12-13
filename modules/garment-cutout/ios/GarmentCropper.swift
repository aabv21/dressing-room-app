import CoreImage
import Foundation
import ImageIO

// The crop on iOS: ImageIO decodes the upright photo just large enough for the crop (subsampling while it
// decodes, never past 4096 px), then the cut is scaled to its size with Lanczos. Free of ExpoModulesCore.
enum GarmentCropper {
  private static let maxDecodeSide = 4096

  /**
   * Cuts `rect` (fractions of the upright photo) out at most `maxSide` px on its longest side, written as a
   * PNG when the photo has alpha, else a JPEG; returns the file and its size.
   */
  static func crop(uri: String, rect: CGRect, maxSide: Int, directory: URL) throws -> (url: URL, width: Int, height: Int) {
    guard let url = localFileURL(uri) else { throw AdjustError.invalidUri(uri) }
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let storedWidth = properties[kCGImagePropertyPixelWidth] as? Int,
      let storedHeight = properties[kCGImagePropertyPixelHeight] as? Int
    else {
      throw AdjustError.unreadable(uri)
    }
    let quarterTurn = ((properties[kCGImagePropertyOrientation] as? Int) ?? 1) >= 5
    let width = Double(quarterTurn ? storedHeight : storedWidth)
    let height = Double(quarterTurn ? storedWidth : storedHeight)

    // The decode keeps up to `maxSide` px across the crop, like the JS fallback's `cropDecodeSide`.
    let share = max(rect.width * width, rect.height * height) / max(width, height)
    let wanted = Int((Double(maxSide) / max(share, 0.0001)).rounded(.up))
    let decodeSide = min(Int(max(width, height)), min(maxDecodeSide, max(maxSide, wanted)))
    let image = try PhotoOutput.decode(source, maxSide: decodeSide, uri: uri)

    let fullWidth = Double(image.width)
    let fullHeight = Double(image.height)
    let left = min(max(0, (rect.minX * fullWidth).rounded()), fullWidth - 1)
    let top = min(max(0, (rect.minY * fullHeight).rounded()), fullHeight - 1)
    let right = min(max(left + 1, (rect.maxX * fullWidth).rounded()), fullWidth)
    let bottom = min(max(top + 1, (rect.maxY * fullHeight).rounded()), fullHeight)
    guard let piece = image.cropping(to: CGRect(x: left, y: top, width: right - left, height: bottom - top)) else {
      throw AdjustError.encoding
    }

    let output = try scaled(piece, maxSide: maxSide)
    let written = try PhotoOutput.write(output, alpha: PhotoOutput.hasAlpha(source, decoded: image), directory: directory)
    return (written, output.width, output.height)
  }

  private static func scaled(_ image: CGImage, maxSide: Int) throws -> CGImage {
    let scale = Double(maxSide) / Double(max(image.width, image.height))
    if scale >= 1 { return image }
    let target = CGRect(
      x: 0, y: 0, width: (Double(image.width) * scale).rounded(), height: (Double(image.height) * scale).rounded())
    // Clamped first, so Lanczos doesn't fade the edges into transparency.
    let resized = CIImage(cgImage: image).clampedToExtent().applyingFilter(
      "CILanczosScaleTransform", parameters: [kCIInputScaleKey: scale, kCIInputAspectRatioKey: 1.0])
    guard
      let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
      let rendered = PhotoOutput.context.createCGImage(resized, from: target, format: .RGBA8, colorSpace: colorSpace)
    else {
      throw AdjustError.encoding
    }
    return rendered
  }
}
