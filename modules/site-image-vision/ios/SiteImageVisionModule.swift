import CoreGraphics
import ExpoModulesCore
import Foundation
import ImageIO
import Photos
import UIKit
import UniformTypeIdentifiers
import Vision

private enum ImageSearchError: LocalizedError {
  case invalidFile, invalidRegion, missingFeature

  var errorDescription: String? {
    switch self {
    case .invalidFile: return "無法讀取照片。"
    case .invalidRegion: return "請框選較大的搜尋範圍。"
    case .missingFeature: return "無法分析這張照片。"
    }
  }
}

public final class SiteImageVisionModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SiteImageVision")

    AsyncFunction("exportPhoneImageAsync") { (assetId: String, folder: String, name: String, preview: Bool, promise: Promise) in
      let destination = try fileURL(folder)
      guard PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized,
            let asset = PHAsset.fetchAssets(withLocalIdentifiers: [assetId], options: nil).firstObject,
            asset.mediaType == .image else {
        throw ImageSearchError.invalidFile
      }
      let options = PHImageRequestOptions()
      options.version = .current
      options.deliveryMode = .highQualityFormat
      options.resizeMode = .fast
      options.isNetworkAccessAllowed = true
      let save: (Data?, String, [AnyHashable: Any]?) -> Void = { data, suffix, info in
        guard (info?[PHImageResultIsDegradedKey] as? Bool) != true else { return }
        guard PHPhotoLibrary.authorizationStatus(for: .readWrite) == .authorized, let data else {
          promise.reject(info?[PHImageErrorKey] as? Error ?? ImageSearchError.invalidFile)
          return
        }
        let file = destination.appendingPathComponent(name).appendingPathExtension(suffix)
        do {
          try data.write(to: file, options: .atomic)
          promise.resolve(file.absoluteString)
        } catch {
          promise.reject(error)
        }
      }
      if preview {
        PHImageManager.default().requestImage(
          for: asset, targetSize: CGSize(width: 1536, height: 1536), contentMode: .aspectFit, options: options
        ) { image, info in
          save(image?.jpegData(compressionQuality: 0.91), "jpg", info)
        }
      } else {
        PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, type, _, info in
          let suffix = type.flatMap { UTType($0)?.preferredFilenameExtension } ?? "image"
          save(data, suffix, info)
        }
      }
    }

    AsyncFunction("copyForSharingAsync") { (uri: String, folder: String, name: String) -> String in
      let original = try fileURL(uri)
      let directory = try fileURL(folder)
      guard let source = CGImageSourceCreateWithURL(original as CFURL, nil),
            let identifier = CGImageSourceGetType(source),
            let suffix = UTType(identifier as String)?.preferredFilenameExtension else {
        throw ImageSearchError.invalidFile
      }
      let copy = directory.appendingPathComponent(name).appendingPathExtension(suffix)
      try FileManager.default.copyItem(at: original, to: copy)
      return copy.absoluteString
    }

    AsyncFunction("shareImagesAsync") { (uris: [String], promise: Promise) in
      let files = try uris.map { try fileURL($0) }
      guard !files.isEmpty, let controller = appContext?.utilities?.currentViewController(), let view = controller.view else {
        throw ImageSearchError.invalidFile
      }
      let share = UIActivityViewController(activityItems: files, applicationActivities: nil)
      if let popover = share.popoverPresentationController {
        popover.sourceView = view
        popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - view.safeAreaInsets.bottom - 24, width: 1, height: 1)
      }
      share.completionWithItemsHandler = { _, completed, _, error in
        if let error { promise.reject(error) }
        else { promise.resolve(completed) }
      }
      controller.present(share, animated: true)
    }
    .runOnQueue(.main)

    AsyncFunction("indexAsync") { (uri: String, indexUri: String, includeRegions: Bool) in
      let image = try loadUprightImage(uri)
      var observations = [try featurePrint(image)]
      // Overlapping tiles let a query crop match an area inside a wider gallery photo.
      if includeRegions {
        for (grid, size) in [(3, 0.5), (4, 0.3)] {
          let step = (1 - size) / Double(grid - 1)
          for row in 0..<grid {
            for column in 0..<grid {
              let rect = [Double(column) * step, Double(row) * step, size, size]
              let observation = autoreleasepool { try? featurePrint(crop(image, region: rect)) }
              if let observation { observations.append(observation) }
            }
          }
        }
      }
      let data = try NSKeyedArchiver.archivedData(withRootObject: observations, requiringSecureCoding: true)
      try data.write(to: fileURL(indexUri), options: .atomic)
    }

    AsyncFunction("rankAsync") { (uri: String, region: [Double], indexUris: [String]) -> [[String: Any]] in
      let image = try loadUprightImage(uri)
      let query = try featurePrint(region.isEmpty ? image : crop(image, region: region))
      var matches: [(Int, Float)] = []
      for (index, indexUri) in indexUris.enumerated() {
        let distance: Float? = autoreleasepool {
          guard let data = try? Data(contentsOf: fileURL(indexUri)),
                let observations = (try? NSKeyedUnarchiver.unarchivedObject(
                  ofClasses: [NSArray.self, VNFeaturePrintObservation.self], from: data
                )) as? [VNFeaturePrintObservation] else { return nil }
          let candidates = region.isEmpty ? Array(observations.prefix(1)) : observations
          return candidates.compactMap { observation -> Float? in
            var distance = Float.infinity
            do {
              try query.computeDistance(&distance, to: observation)
              return distance.isFinite ? distance : nil
            } catch {
              return nil
            }
          }.min()
        }
        if let distance { matches.append((index, distance)) }
      }
      return matches.sorted { $0.1 < $1.1 }.map { ["index": $0.0, "distance": Double($0.1)] }
    }
  }
}

private func fileURL(_ uri: String) throws -> URL {
  guard let url = URL(string: uri), url.isFileURL else { throw ImageSearchError.invalidFile }
  return url
}

private func loadUprightImage(_ uri: String) throws -> CGImage {
  let url = try fileURL(uri)
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: 1536
  ]
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
    throw ImageSearchError.invalidFile
  }
  return image
}

private func crop(_ image: CGImage, region: [Double]) throws -> CGImage {
  guard region.count == 4, region.allSatisfy({ $0.isFinite && $0 >= 0 && $0 <= 1 }) else {
    throw ImageSearchError.invalidRegion
  }
  let w = Double(image.width), h = Double(image.height)
  let bounds = CGRect(x: 0, y: 0, width: w, height: h)
  let rect = CGRect(x: region[0] * w, y: region[1] * h, width: region[2] * w, height: region[3] * h)
    .integral.intersection(bounds)
  guard rect.width >= 12, rect.height >= 12, let result = image.cropping(to: rect) else {
    throw ImageSearchError.invalidRegion
  }
  return result
}

private func featurePrint(_ image: CGImage) throws -> VNFeaturePrintObservation {
  let request = VNGenerateImageFeaturePrintRequest()
  request.revision = VNGenerateImageFeaturePrintRequestRevision1
  request.imageCropAndScaleOption = .scaleFill
  try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
  guard let result = request.results?.first else { throw ImageSearchError.missingFeature }
  return result
}
