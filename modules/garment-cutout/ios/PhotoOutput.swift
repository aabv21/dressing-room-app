import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

// What the color fix and the crop share on iOS: one Core Image context, the bounded decode, and the
// PNG-or-JPEG write. Free of ExpoModulesCore, like GarmentAdjuster.swift, so a Mac builds it with swiftc.
enum PhotoOutput {
  /** One context for every render: building one per call costs a Metal setup each time. */
  static let context = CIContext()

  private static let jpegQuality = 0.92

  /** The image at most `maxSide` px on its longest side (never upscaled), EXIF orientation applied. */
  static func decode(_ source: CGImageSource, maxSide: Int, uri: String) throws -> CGImage {
    let options: [CFString: Any] = [
      kCGImageSourceThumbnailMaxPixelSize: maxSide,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw AdjustError.unreadable(uri)
    }
    return image
  }

  /**
   * Whether the photo has an alpha channel, read from the file's own properties: a decoded thumbnail's
   * alpha info is the decoder's choice, not the photo's. The decoded image decides when the file says nothing.
   */
  static func hasAlpha(_ source: CGImageSource, decoded: CGImage) -> Bool {
    if let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let alpha = properties[kCGImagePropertyHasAlpha] as? Bool
    {
      return alpha
    }
    switch decoded.alphaInfo {
    case .none, .noneSkipFirst, .noneSkipLast:
      return false
    default:
      return true
    }
  }

  /** Writes `image` into `directory`: a PNG when it has alpha (a cut-out keeps its transparency), else a JPEG at 0.92. */
  static func write(_ image: CGImage, alpha: Bool, directory: URL) throws -> URL {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let type = alpha ? UTType.png : UTType.jpeg
    let url = directory.appendingPathComponent("\(UUID().uuidString).\(alpha ? "png" : "jpg")")
    guard let destination = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil)
    else {
      throw AdjustError.encoding
    }
    let properties: [CFString: Any] = alpha ? [:] : [kCGImageDestinationLossyCompressionQuality: jpegQuality]
    CGImageDestinationAddImage(destination, image, properties as CFDictionary)
    guard CGImageDestinationFinalize(destination) else {
      throw AdjustError.encoding
    }
    return url
  }
}
