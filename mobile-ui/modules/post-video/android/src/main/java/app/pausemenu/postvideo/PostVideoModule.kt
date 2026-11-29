package app.pausemenu.postvideo

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import androidx.media3.transformer.AudioEncoderSettings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

class CompressOptions : Record {
  @Field val startMs: Double = 0.0
  @Field val endMs: Double = 0.0
  @Field val maxEdge: Int = 1280
  @Field val videoBitrate: Int = 2_500_000
  @Field val audioBitrate: Int = 128_000
  @Field val maxFps: Double = 30.0
}

private class PostVideoException(message: String, cause: Throwable? = null) :
  CodedException("ERR_POST_VIDEO", message, cause)

private data class Info(val durationMs: Long, val width: Int, val height: Int)

/** Trims and compresses the picked video on the device with Media3 Transformer. */
@UnstableApi
class PostVideoModule : Module() {
  private class Job(val transformer: Transformer, val promise: Promise, val output: File, val ticker: Runnable)

  private val main = Handler(Looper.getMainLooper())
  private val jobs = mutableMapOf<String, Job>()

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PostVideo")

    Events("onProgress")

    AsyncFunction("inspect") { uri: Uri ->
      val info = inspect(uri)
      mapOf("durationMs" to info.durationMs, "width" to info.width, "height" to info.height)
    }

    AsyncFunction("frames") { uri: Uri, timesMs: List<Double>, maxEdge: Int ->
      frames(uri, timesMs, maxEdge)
    }

    AsyncFunction("compress") { id: String, uri: Uri, options: CompressOptions, promise: Promise ->
      compress(id, uri, options, promise)
    }.runOnQueue(Queues.MAIN)

    Function("cancel") { id: String ->
      main.post {
        val job = jobs.remove(id) ?: return@post
        main.removeCallbacks(job.ticker)
        job.transformer.cancel()
        job.output.delete()
        job.promise.reject(PostVideoException("cancelled"))
      }
      Unit
    }

    OnDestroy {
      main.post {
        jobs.values.forEach { job ->
          main.removeCallbacks(job.ticker)
          job.transformer.cancel()
          job.output.delete()
        }
        jobs.clear()
      }
    }
  }

  private fun <T> withRetriever(uri: Uri, block: (MediaMetadataRetriever) -> T): T {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, uri)
      return block(retriever)
    } catch (error: PostVideoException) {
      throw error
    } catch (error: Exception) {
      throw PostVideoException("unreadable video", error)
    } finally {
      runCatching { retriever.release() }
    }
  }

  private fun inspect(uri: Uri): Info = withRetriever(uri) { retriever ->
    fun number(key: Int) = retriever.extractMetadata(key)?.toLongOrNull()
    val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toInt() ?: throw PostVideoException("no video track")
    val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toInt() ?: throw PostVideoException("no video track")
    val rotation = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toInt() ?: 0
    val duration = number(MediaMetadataRetriever.METADATA_KEY_DURATION) ?: 0L
    if (rotation % 180 == 0) Info(duration, width, height) else Info(duration, height, width)
  }

  private fun frames(uri: Uri, timesMs: List<Double>, maxEdge: Int): List<String> = withRetriever(uri) { retriever ->
    timesMs.mapNotNull { time ->
      val bitmap = runCatching {
        retriever.getFrameAtTime((time * 1000).toLong(), MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
      }.getOrNull() ?: return@mapNotNull null

      val scale = min(1f, maxEdge.toFloat() / max(bitmap.width, bitmap.height))
      val sized = if (scale < 1f) {
        Bitmap.createScaledBitmap(bitmap, max(1, (bitmap.width * scale).roundToInt()), max(1, (bitmap.height * scale).roundToInt()), true)
      } else {
        bitmap
      }
      val file = File(context.cacheDir, "${UUID.randomUUID()}.jpg")
      FileOutputStream(file).use { sized.compress(Bitmap.CompressFormat.JPEG, 82, it) }
      if (sized !== bitmap) sized.recycle()
      bitmap.recycle()
      Uri.fromFile(file).toString()
    }
  }

  private fun compress(id: String, uri: Uri, options: CompressOptions, promise: Promise) {
    val info = try {
      inspect(uri)
    } catch (error: CodedException) {
      promise.reject(error)
      return
    }

    val startMs = max(0L, options.startMs.toLong())
    val endMs = if (options.endMs > 0) min(options.endMs.toLong(), info.durationMs) else info.durationMs
    if (endMs <= startMs) {
      promise.reject(PostVideoException("empty range"))
      return
    }

    val scale = min(1.0, options.maxEdge.toDouble() / max(info.width, info.height))
    val width = even(info.width * scale)
    val height = even(info.height * scale)

    val mediaItem = MediaItem.Builder()
      .setUri(uri)
      .setClippingConfiguration(
        MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs).setEndPositionMs(endMs).build()
      )
      .build()
    val videoEffects = listOf<Effect>(
      Presentation.createForWidthAndHeight(width, height, Presentation.LAYOUT_SCALE_TO_FIT),
      FrameDropEffect.createDefaultFrameDropEffect(options.maxFps.toFloat())
    )
    val edited = EditedMediaItem.Builder(mediaItem).setEffects(Effects(emptyList(), videoEffects)).build()
    val composition = Composition.Builder(EditedMediaItemSequence.Builder(edited).build())
      // HDR clips are tone mapped to SDR so that they look right everywhere.
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .build()

    val output = File(context.cacheDir, "${UUID.randomUUID()}.mp4")
    val progress = ProgressHolder()
    val listener = object : Transformer.Listener {
      override fun onCompleted(composition: Composition, exportResult: ExportResult) {
        val job = jobs.remove(id) ?: return
        main.removeCallbacks(job.ticker)
        val written = try {
          inspect(Uri.fromFile(output))
        } catch (error: CodedException) {
          output.delete()
          promise.reject(error)
          return
        }
        sendEvent("onProgress", mapOf("id" to id, "progress" to 1.0))
        promise.resolve(
          mapOf(
            "uri" to Uri.fromFile(output).toString(),
            "durationMs" to written.durationMs,
            "width" to written.width,
            "height" to written.height,
            "sizeBytes" to output.length()
          )
        )
      }

      override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) {
        val job = jobs.remove(id) ?: return
        main.removeCallbacks(job.ticker)
        output.delete()
        promise.reject(PostVideoException(exportException.errorCodeName, exportException))
      }
    }

    val transformer = Transformer.Builder(context)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .setMuxerFactory(MetadataStrippingMuxerFactory())
      .setEncoderFactory(
        // Explicit settings also force a re-encode: an untouched H.264 file would otherwise be copied as is.
        DefaultEncoderFactory.Builder(context)
          .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(options.videoBitrate).build())
          .setRequestedAudioEncoderSettings(AudioEncoderSettings.Builder().setBitrate(options.audioBitrate).build())
          .build()
      )
      .addListener(listener)
      .build()

    val ticker = object : Runnable {
      override fun run() {
        val job = jobs[id] ?: return
        if (job.transformer.getProgress(progress) == Transformer.PROGRESS_STATE_AVAILABLE) {
          sendEvent("onProgress", mapOf("id" to id, "progress" to progress.progress / 100.0))
        }
        main.postDelayed(this, 200)
      }
    }

    jobs[id] = Job(transformer, promise, output, ticker)
    try {
      transformer.start(composition, output.absolutePath)
      main.postDelayed(ticker, 200)
    } catch (error: Exception) {
      jobs.remove(id)
      output.delete()
      promise.reject(PostVideoException("export failed", error))
    }
  }

  private fun even(value: Double): Int = max(2, (value / 2).roundToInt() * 2)
}
