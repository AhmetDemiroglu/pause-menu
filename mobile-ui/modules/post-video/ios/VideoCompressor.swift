import AVFoundation
import ExpoModulesCore

/// Reads the chosen range, renders it upright at the target size in SDR and writes H.264 + AAC.
/// A fresh file is written, so no metadata (location, device) is carried over.
final class VideoCompressor {
  private let source: URL
  private let options: CompressOptions
  private let onProgress: (Double) -> Void
  private let queue = DispatchQueue(label: "app.pausemenu.postvideo")
  private let stateLock = NSLock()
  private var cancelled = false
  private var lastProgress = 0.0

  init(source: URL, options: CompressOptions, onProgress: @escaping (Double) -> Void) {
    self.source = source
    self.options = options
    self.onProgress = onProgress
  }

  func cancel() {
    stateLock.lock()
    cancelled = true
    stateLock.unlock()
  }

  private var isCancelled: Bool {
    stateLock.lock()
    defer { stateLock.unlock() }
    return cancelled
  }

  func run() async throws -> [String: Any] {
    let asset = AVURLAsset(url: source)
    guard let videoTrack = try await asset.loadTracks(withMediaType: .video).first else {
      throw PostVideoException("no video track")
    }
    let audioTrack = try await asset.loadTracks(withMediaType: .audio).first
    let duration = try await asset.load(.duration)
    let (natural, transform, nominalRate) = try await videoTrack.load(.naturalSize, .preferredTransform, .nominalFrameRate)

    let start = CMTime(seconds: max(0, options.startMs / 1000), preferredTimescale: 600)
    let requestedEnd = options.endMs > 0 ? CMTime(seconds: options.endMs / 1000, preferredTimescale: 600) : duration
    let end = CMTimeMinimum(requestedEnd, duration)
    guard CMTimeCompare(end, start) > 0 else { throw PostVideoException("empty range") }
    let range = CMTimeRange(start: start, end: end)

    // Upright rectangle of the source, scaled so that the longer edge fits.
    let upright = CGRect(origin: .zero, size: natural).applying(transform)
    let displayWidth = abs(upright.width)
    let displayHeight = abs(upright.height)
    let scale = min(1, CGFloat(options.maxEdge) / max(displayWidth, displayHeight))
    let target = CGSize(width: VideoGeometry.even(displayWidth * scale), height: VideoGeometry.even(displayHeight * scale))
    let fps = nominalRate > 0 ? min(Double(nominalRate), options.maxFps) : options.maxFps

    let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: videoTrack)
    layer.setTransform(
      transform
        .concatenating(CGAffineTransform(translationX: -upright.origin.x, y: -upright.origin.y))
        .concatenating(CGAffineTransform(scaleX: target.width / displayWidth, y: target.height / displayHeight)),
      at: .zero)
    let instruction = AVMutableVideoCompositionInstruction()
    instruction.timeRange = CMTimeRange(start: .zero, duration: duration)
    instruction.layerInstructions = [layer]
    let composition = AVMutableVideoComposition()
    composition.renderSize = target
    composition.frameDuration = CMTime(value: 1, timescale: CMTimeScale(max(1, fps.rounded())))
    composition.instructions = [instruction]
    // HDR (Dolby Vision / HLG) clips are tone mapped to SDR so that they look right everywhere.
    composition.colorPrimaries = AVVideoColorPrimaries_ITU_R_709_2
    composition.colorTransferFunction = AVVideoTransferFunction_ITU_R_709_2
    composition.colorYCbCrMatrix = AVVideoYCbCrMatrix_ITU_R_709_2

    let reader = try AVAssetReader(asset: asset)
    reader.timeRange = range
    let videoOutput = AVAssetReaderVideoCompositionOutput(
      videoTracks: [videoTrack],
      videoSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
    videoOutput.videoComposition = composition
    videoOutput.alwaysCopiesSampleData = false
    guard reader.canAdd(videoOutput) else { throw PostVideoException("unreadable video") }
    reader.add(videoOutput)

    var audioOutput: AVAssetReaderAudioMixOutput?
    if let audioTrack {
      let output = AVAssetReaderAudioMixOutput(
        audioTracks: [audioTrack],
        audioSettings: [
          AVFormatIDKey: kAudioFormatLinearPCM,
          AVSampleRateKey: 44_100,
          AVNumberOfChannelsKey: 2,
          AVLinearPCMBitDepthKey: 16,
          AVLinearPCMIsFloatKey: false,
          AVLinearPCMIsBigEndianKey: false,
          AVLinearPCMIsNonInterleaved: false,
        ])
      output.alwaysCopiesSampleData = false
      if reader.canAdd(output) {
        reader.add(output)
        audioOutput = output
      }
    }

    let destination = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).mp4")
    let writer = try AVAssetWriter(outputURL: destination, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let videoInput = AVAssetWriterInput(
      mediaType: .video,
      outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: Int(target.width),
        AVVideoHeightKey: Int(target.height),
        AVVideoColorPropertiesKey: [
          AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
          AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
          AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
        ],
        AVVideoCompressionPropertiesKey: [
          AVVideoAverageBitRateKey: options.videoBitrate,
          AVVideoMaxKeyFrameIntervalDurationKey: 2,
          AVVideoExpectedSourceFrameRateKey: Int(fps.rounded()),
          AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        ],
      ])
    videoInput.expectsMediaDataInRealTime = false
    guard writer.canAdd(videoInput) else { throw PostVideoException("unwritable video") }
    writer.add(videoInput)

    var audioInput: AVAssetWriterInput?
    if audioOutput != nil {
      let input = AVAssetWriterInput(
        mediaType: .audio,
        outputSettings: [
          AVFormatIDKey: kAudioFormatMPEG4AAC,
          AVSampleRateKey: 44_100,
          AVNumberOfChannelsKey: 2,
          AVEncoderBitRateKey: options.audioBitrate,
        ])
      input.expectsMediaDataInRealTime = false
      if writer.canAdd(input) {
        writer.add(input)
        audioInput = input
      }
    }

    guard reader.startReading() else { throw reader.error ?? PostVideoException("unreadable video") }
    guard writer.startWriting() else { throw writer.error ?? PostVideoException("unwritable video") }
    writer.startSession(atSourceTime: start)

    let group = DispatchGroup()
    pump(from: videoOutput, to: videoInput, reader: reader, writer: writer, group: group) { [self] time in
      report(CMTimeSubtract(time, start).seconds / max(0.01, range.duration.seconds))
    }
    if let audioOutput, let audioInput {
      pump(from: audioOutput, to: audioInput, reader: reader, writer: writer, group: group, onSample: nil)
    }
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      group.notify(queue: queue) { continuation.resume() }
    }

    if isCancelled {
      reader.cancelReading()
      writer.cancelWriting()
      try? FileManager.default.removeItem(at: destination)
      throw PostVideoException("cancelled")
    }
    if reader.status == .failed {
      writer.cancelWriting()
      try? FileManager.default.removeItem(at: destination)
      throw reader.error ?? PostVideoException("unreadable video")
    }

    writer.endSession(atSourceTime: end)
    await writer.finishWriting()
    guard writer.status == .completed else {
      try? FileManager.default.removeItem(at: destination)
      throw writer.error ?? PostVideoException("unwritable video")
    }

    onProgress(1)
    let size = (try? FileManager.default.attributesOfItem(atPath: destination.path)[.size] as? NSNumber)?.intValue ?? 0
    let written = try await AVURLAsset(url: destination).load(.duration)
    return [
      "uri": destination.absoluteString,
      "durationMs": written.seconds * 1000,
      "width": Int(target.width),
      "height": Int(target.height),
      "sizeBytes": size,
    ]
  }

  private func pump(
    from output: AVAssetReaderOutput,
    to input: AVAssetWriterInput,
    reader: AVAssetReader,
    writer: AVAssetWriter,
    group: DispatchGroup,
    onSample: ((CMTime) -> Void)?
  ) {
    group.enter()
    var finished = false
    let finish = {
      guard !finished else { return }
      finished = true
      input.markAsFinished()
      group.leave()
    }
    // Each input drains on its own queue; the writer interleaves them.
    input.requestMediaDataWhenReady(on: DispatchQueue(label: "app.pausemenu.postvideo.pump")) { [self] in
      while input.isReadyForMoreMediaData {
        if isCancelled || writer.status != .writing {
          finish()
          return
        }
        guard let sample = output.copyNextSampleBuffer() else {
          finish()
          return
        }
        onSample?(CMSampleBufferGetPresentationTimeStamp(sample))
        if !input.append(sample) {
          finish()
          return
        }
      }
    }
  }

  private func report(_ value: Double) {
    let progress = min(1, max(0, value))
    stateLock.lock()
    let shouldSend = progress - lastProgress >= 0.01
    if shouldSend { lastProgress = progress }
    stateLock.unlock()
    if shouldSend { onProgress(progress) }
  }
}
