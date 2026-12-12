import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

// The color fix on iOS, kept free of ExpoModulesCore so it also builds as a plain macOS check: the
// same gray-world math as Android's ColorFix.kt, then Core Image's temperature, tint and exposure.

struct AdjustSettings {
  let warmth: Double
  let tint: Double
  let exposure: Double
  let auto: Bool
}

enum AdjustError: Error {
  case invalidUri(String)
  case unreadable(String)
  case encoding
}

/** A `file://` URI or an absolute path as a file URL; nil for anything else. */
func localFileURL(_ uri: String) -> URL? {
  if let url = URL(string: uri), url.isFileURL {
    return url
  }
  return uri.hasPrefix("/") ? URL(fileURLWithPath: uri) : nil
}

enum ColorMath {
  /** Auto white balance never moves a channel by more than this factor. */
  static let maxGain: Double = 1.5
  private static let minAlpha = 16
  private static let blown = 250
  // The cast is read off the brightest fifth of the photo, where a near-neutral surface is most likely.
  private static let brightShare = 0.2
  // The mean weight at which those pixels look neutral enough to trust fully, as in ColorFix.kt.
  private static let trustedWeight = 0.3

  /**
   * Gray-world gains over the brightest non-premultiplied RGBA pixels, each weighing its alpha times
   * (1 − saturation)², clamped and scaled by how neutral they look, as in ColorFix.kt.
   */
  static func grayWorldGains(rgba: [UInt8]) -> [Float] {
    var usable: [(r: Int, g: Int, b: Int, a: Int, luma: Int)] = []
    var index = 0
    while index + 3 < rgba.count {
      let r = Int(rgba[index])
      let g = Int(rgba[index + 1])
      let b = Int(rgba[index + 2])
      let a = Int(rgba[index + 3])
      index += 4
      if a < minAlpha || (r >= blown && g >= blown && b >= blown) { continue }
      usable.append((r, g, b, a, (299 * r + 587 * g + 114 * b) / 1000))
    }
    if usable.isEmpty { return [1, 1, 1] }
    let lumas = usable.map(\.luma).sorted()
    let threshold = lumas[Int(Double(lumas.count - 1) * (1 - brightShare))]

    var sums = [0.0, 0.0, 0.0]
    var total = 0.0
    var count = 0
    for pixel in usable where pixel.luma >= threshold {
      let brightest = max(pixel.r, pixel.g, pixel.b)
      let saturation = brightest == 0 ? 0 : Double(brightest - min(pixel.r, pixel.g, pixel.b)) / Double(brightest)
      let weight = Double(pixel.a) / 255 * (1 - saturation) * (1 - saturation)
      sums[0] += weight * Double(pixel.r)
      sums[1] += weight * Double(pixel.g)
      sums[2] += weight * Double(pixel.b)
      total += weight
      count += 1
    }
    if count == 0 || total <= 0 { return [1, 1, 1] }
    let means = sums.map { $0 / total }
    if means.contains(where: { $0 < 1 }) { return [1, 1, 1] }
    let gray = means.reduce(0, +) / 3
    let trust = min(1, total / Double(count) / trustedWeight)
    return means.map { mean in
      let gain = min(maxGain, max(1 / maxGain, gray / mean))
      return Float(1 + (gain - 1) * trust)
    }
  }
}

enum GarmentAdjuster {
  private static let maxSourceSide = 2048
  // A fixed-size sample gives the editor's small preview the same auto white balance as the full-size save.
  private static let sampleSide = 128
  private static let jpegQuality = 0.92
  // CITemperatureAndTint moves the white point from `inputNeutral` to `inputTargetNeutral`. Warmth moves it
  // in mireds (1e6 / kelvin), where the effect is about even both ways; the spans were matched on a gray
  // card to ColorFix.kt's slider ends (red/blue about 1.5 apart, green down 15 %).
  private static let neutralKelvin: CGFloat = 6500
  private static let warmthMireds: CGFloat = 90
  private static let tintSpan: CGFloat = 60
  private static let encodedGamma: Float = 2.2

  /** Writes the adjusted photo into `directory` as a PNG when it has alpha, else a JPEG, and returns its URL. */
  static func adjust(uri: String, settings: AdjustSettings, directory: URL) throws -> URL {
    guard let url = localFileURL(uri) else { throw AdjustError.invalidUri(uri) }
    let source = try decodeCapped(url, uri: uri)
    var image = CIImage(cgImage: source)

    if settings.auto {
      // The gains are for encoded values; Core Image works in linear light, hence the power.
      let gains = ColorMath.grayWorldGains(rgba: sample(source)).map { CGFloat(powf($0, encodedGamma)) }
      image = image.applyingFilter(
        "CIColorMatrix",
        parameters: [
          "inputRVector": CIVector(x: gains[0], y: 0, z: 0, w: 0),
          "inputGVector": CIVector(x: 0, y: gains[1], z: 0, w: 0),
          "inputBVector": CIVector(x: 0, y: 0, z: gains[2], w: 0),
          "inputAVector": CIVector(x: 0, y: 0, z: 0, w: 1),
          "inputBiasVector": CIVector(x: 0, y: 0, z: 0, w: 0),
        ])
    }
    let warmth = CGFloat(min(1, max(-1, settings.warmth)))
    let tint = CGFloat(min(1, max(-1, settings.tint)))
    if warmth != 0 || tint != 0 {
      image = image.applyingFilter(
        "CITemperatureAndTint",
        parameters: [
          "inputNeutral": CIVector(x: 1e6 / (1e6 / neutralKelvin - warmthMireds * warmth), y: tintSpan * tint),
          "inputTargetNeutral": CIVector(x: neutralKelvin, y: 0),
        ])
    }
    let exposure = min(1, max(-1, settings.exposure))
    if exposure != 0 {
      image = image.applyingFilter("CIExposureAdjust", parameters: [kCIInputEVKey: exposure])
    }

    guard
      let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
      let rendered = CIContext().createCGImage(
        image, from: CGRect(x: 0, y: 0, width: source.width, height: source.height), format: .RGBA8,
        colorSpace: colorSpace)
    else {
      throw AdjustError.encoding
    }
    return try write(rendered, alpha: hasAlpha(source), directory: directory)
  }

  // Decodes at most `maxSourceSide` px on the longest side (never upscaled), EXIF orientation applied.
  private static func decodeCapped(_ url: URL, uri: String) throws -> CGImage {
    let options: [CFString: Any] = [
      kCGImageSourceThumbnailMaxPixelSize: maxSourceSide,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    guard
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else {
      throw AdjustError.unreadable(uri)
    }
    return image
  }

  private static func hasAlpha(_ image: CGImage) -> Bool {
    switch image.alphaInfo {
    case .none, .noneSkipFirst, .noneSkipLast:
      return false
    default:
      return true
    }
  }

  /** At most `sampleSide` px as non-premultiplied RGBA bytes (Core Graphics draws premultiplied). */
  private static func sample(_ image: CGImage) -> [UInt8] {
    let scale = min(1, Double(sampleSide) / Double(max(image.width, image.height)))
    let width = max(1, Int((Double(image.width) * scale).rounded()))
    let height = max(1, Int((Double(image.height) * scale).rounded()))
    var bytes = [UInt8](repeating: 0, count: width * height * 4)
    guard let colorSpace = CGColorSpace(name: CGColorSpace.sRGB) else { return [] }
    let drawn = bytes.withUnsafeMutableBytes { buffer -> Bool in
      guard
        let context = CGContext(
          data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
          space: colorSpace, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
      else {
        return false
      }
      context.interpolationQuality = .medium
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      return true
    }
    if !drawn { return [] }
    var index = 0
    while index + 3 < bytes.count {
      let alpha = Int(bytes[index + 3])
      if alpha > 0 && alpha < 255 {
        for channel in 0..<3 {
          bytes[index + channel] = UInt8(min(255, Int(bytes[index + channel]) * 255 / alpha))
        }
      }
      index += 4
    }
    return bytes
  }

  private static func write(_ image: CGImage, alpha: Bool, directory: URL) throws -> URL {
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
