import CoreImage
import ExpoModulesCore
import ImageIO
import UniformTypeIdentifiers
import Vision

public class GarmentCutoutModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GarmentCutout")

    Function("isAvailable") { () -> Bool in
      if #available(iOS 17, *) {
        return true
      }
      return false
    }

    // A cut-out takes a second or more: it runs on a global queue of its own, not the module queue
    // other async native calls share.
    AsyncFunction("cutOut") { (uri: String) -> String? in
      guard #available(iOS 17, *) else {
        throw CutOutUnavailableException()
      }
      return try GarmentCutter.cutOut(uri: uri)
    }.runOnQueue(DispatchQueue.global(qos: .userInitiated))

    // Decoding, filtering and encoding a 2048 px photo takes a few hundred ms: a global queue too.
    AsyncFunction("adjust") { (uri: String, options: AdjustOptions) -> String in
      guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
        throw AdjustFailedException("no caches directory")
      }
      let settings = AdjustSettings(
        warmth: options.warmth, tint: options.tint, exposure: options.exposure, auto: options.auto)
      do {
        return try GarmentAdjuster.adjust(
          uri: uri, settings: settings, directory: caches.appendingPathComponent("garment-cutout", isDirectory: true)
        ).absoluteString
      } catch {
        throw AdjustFailedException(String(describing: error))
      }
    }.runOnQueue(DispatchQueue.global(qos: .userInitiated))

    AsyncFunction("crop") { (uri: String, rect: CropRectRecord, maxSide: Int) -> [String: Any] in
      guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else {
        throw CropFailedException("no caches directory")
      }
      do {
        let result = try GarmentCropper.crop(
          uri: uri, rect: CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height), maxSide: maxSide,
          directory: caches.appendingPathComponent("garment-cutout", isDirectory: true))
        return ["uri": result.url.absoluteString, "width": result.width, "height": result.height]
      } catch {
        throw CropFailedException(String(describing: error))
      }
    }.runOnQueue(DispatchQueue.global(qos: .userInitiated))

    AsyncFunction("averageColors") { (uri: String, rects: [CropRectRecord]) -> [[String: Any]] in
      do {
        let means = try ColorSampler.average(
          uri: uri, rects: rects.map { CGRect(x: $0.x, y: $0.y, width: $0.width, height: $0.height) })
        return means.map { ["red": $0.red, "green": $0.green, "blue": $0.blue, "pixels": $0.pixels] }
      } catch {
        throw AverageColorsFailedException(String(describing: error))
      }
    }.runOnQueue(DispatchQueue.global(qos: .userInitiated))
  }
}

/** A crop in fractions of the upright photo, each 0–1. */
struct CropRectRecord: Record {
  @Field var x: Double = 0
  @Field var y: Double = 0
  @Field var width: Double = 1
  @Field var height: Double = 1
}

/** The color fix's settings, each from -1 to 1 (GarmentAdjuster clamps them). */
struct AdjustOptions: Record {
  @Field var warmth: Double = 0
  @Field var tint: Double = 0
  @Field var exposure: Double = 0
  @Field var auto: Bool = false
}

@available(iOS 17, *)
private enum GarmentCutter {
  // A 48 MP photo would need several hundred MB for the mask and the render; the upload pipeline
  // resizes to 784 px anyway.
  private static let maxSourceSide = 2048

  static func cutOut(uri: String) throws -> String? {
    let image = try decodeCapped(try fileUrl(from: uri), uri: uri)

    let request = VNGenerateForegroundInstanceMaskRequest()
    // The decoded image already has the EXIF orientation applied, so it is upright.
    let handler = VNImageRequestHandler(cgImage: image)
    try handler.perform([request])
    guard let observation = request.results?.first, !observation.allInstances.isEmpty else {
      return nil
    }

    let masked = try observation.generateMaskedImage(
      ofInstances: observation.allInstances,
      from: handler,
      croppedToInstancesExtent: true
    )
    let maskedImage = CIImage(cvPixelBuffer: masked)
    let context = CIContext()
    guard
      let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
      let cgImage = context.createCGImage(
        maskedImage, from: maskedImage.extent, format: .RGBA8, colorSpace: colorSpace)
    else {
      throw PngEncodingException()
    }
    return try writePng(cgImage).absoluteString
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
      throw UnreadableImageException(uri)
    }
    return image
  }

  private static func fileUrl(from uri: String) throws -> URL {
    guard let url = localFileURL(uri) else {
      throw InvalidUriException(uri)
    }
    return url
  }

  private static func writePng(_ image: CGImage) throws -> URL {
    guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
    else {
      throw PngEncodingException()
    }
    let directory = caches.appendingPathComponent("garment-cutout", isDirectory: true)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let url = directory.appendingPathComponent("\(UUID().uuidString).png")

    guard
      let destination = CGImageDestinationCreateWithURL(
        url as CFURL, UTType.png.identifier as CFString, 1, nil)
    else {
      throw PngEncodingException()
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else {
      throw PngEncodingException()
    }
    return url
  }
}

private final class CutOutUnavailableException: Exception {
  override var reason: String {
    "Garment cut-out needs iOS 17 or later"
  }
}

private final class InvalidUriException: GenericException<String> {
  override var reason: String {
    "Not a file URI: \(param)"
  }
}

private final class UnreadableImageException: GenericException<String> {
  override var reason: String {
    "Could not read the image at \(param)"
  }
}

private final class AdjustFailedException: GenericException<String> {
  override var reason: String {
    "Photo color fix failed: \(param)"
  }
}

private final class CropFailedException: GenericException<String> {
  override var reason: String {
    "Photo crop failed: \(param)"
  }
}

private final class AverageColorsFailedException: GenericException<String> {
  override var reason: String {
    "Color sampling failed: \(param)"
  }
}

private final class PngEncodingException: Exception {
  override var reason: String {
    "Could not write the cut-out PNG"
  }
}
