import AVFoundation
import ExpoModulesCore
import UIKit

struct CompressOptions: Record {
  @Field var startMs: Double = 0
  @Field var endMs: Double = 0
  @Field var maxEdge: Int = 1280
  @Field var videoBitrate: Int = 2_500_000
  @Field var audioBitrate: Int = 128_000
  @Field var maxFps: Double = 30
}

final class PostVideoException: GenericException<String> {
  override var reason: String { param }
}

public class PostVideoModule: Module {
  private var jobs: [String: VideoCompressor] = [:]
  private let lock = NSLock()

  public func definition() -> ModuleDefinition {
    Name("PostVideo")

    Events("onProgress")

    AsyncFunction("inspect") { (uri: URL) -> [String: Any] in
      let asset = AVURLAsset(url: uri)
      guard let track = try await asset.loadTracks(withMediaType: .video).first else {
        throw PostVideoException("no video track")
      }
      let size = try await VideoGeometry.displaySize(of: track)
      let duration = try await asset.load(.duration)
      return ["durationMs": duration.seconds * 1000, "width": size.width, "height": size.height]
    }

    AsyncFunction("frames") { (uri: URL, timesMs: [Double], maxEdge: Int) -> [String] in
      let generator = AVAssetImageGenerator(asset: AVURLAsset(url: uri))
      generator.appliesPreferredTrackTransform = true
      generator.maximumSize = CGSize(width: maxEdge, height: maxEdge)
      generator.requestedTimeToleranceBefore = CMTime(seconds: 0.5, preferredTimescale: 600)
      generator.requestedTimeToleranceAfter = CMTime(seconds: 0.5, preferredTimescale: 600)

      var uris: [String] = []
      for time in timesMs {
        guard
          let image = try? generator.copyCGImage(at: CMTime(seconds: time / 1000, preferredTimescale: 600), actualTime: nil),
          let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.82)
        else { continue }
        let target = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).jpg")
        try data.write(to: target)
        uris.append(target.absoluteString)
      }
      return uris
    }

    AsyncFunction("compress") { (id: String, uri: URL, options: CompressOptions) -> [String: Any] in
      let compressor = VideoCompressor(source: uri, options: options) { [weak self] progress in
        self?.sendEvent("onProgress", ["id": id, "progress": progress])
      }
      self.store(compressor, for: id)
      defer { self.store(nil, for: id) }
      return try await compressor.run()
    }

    Function("cancel") { (id: String) in
      self.lock.lock()
      let job = self.jobs[id]
      self.lock.unlock()
      job?.cancel()
    }
  }

  private func store(_ job: VideoCompressor?, for id: String) {
    lock.lock()
    jobs[id] = job
    lock.unlock()
  }
}

enum VideoGeometry {
  static func displaySize(of track: AVAssetTrack) async throws -> CGSize {
    let (natural, transform) = try await track.load(.naturalSize, .preferredTransform)
    let rect = CGRect(origin: .zero, size: natural).applying(transform)
    return CGSize(width: abs(rect.width), height: abs(rect.height))
  }

  static func even(_ value: CGFloat) -> CGFloat {
    max(2, (value / 2).rounded() * 2)
  }
}
