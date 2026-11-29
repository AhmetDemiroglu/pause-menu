package app.pausemenu.postvideo

import androidx.media3.common.Metadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.muxer.Muxer
import androidx.media3.transformer.DefaultMuxer
import com.google.common.collect.ImmutableList

/**
 * The default muxer writes the source's metadata (GPS position included) into the new file.
 * Post videos are public, so every metadata entry is dropped.
 */
@UnstableApi
class MetadataStrippingMuxerFactory(
  private val delegate: Muxer.Factory = DefaultMuxer.Factory()
) : Muxer.Factory {
  override fun create(path: String): Muxer = StrippingMuxer(delegate.create(path))

  override fun getSupportedSampleMimeTypes(trackType: Int): ImmutableList<String> =
    delegate.getSupportedSampleMimeTypes(trackType)

  private class StrippingMuxer(private val inner: Muxer) : Muxer by inner {
    override fun addMetadataEntry(metadataEntry: Metadata.Entry) = Unit
  }
}
