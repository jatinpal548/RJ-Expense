package expo.modules.rjpstextrecognition

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Runs Google ML Kit text recognition on a local image. Recognition happens on ML Kit's own
 * worker threads (never on the JS thread) with bundled models, so no image data leaves the device.
 */
class RjpsTextRecognitionModule : Module() {
  private val latin: TextRecognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }
  private val devanagari: TextRecognizer by lazy {
    TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
  }

  override fun definition() = ModuleDefinition {
    Name("RjpsTextRecognition")

    Function("isAvailable") { true }

    AsyncFunction("recognize") { uri: String, script: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("E_NO_CONTEXT", "React context unavailable", null)
        return@AsyncFunction
      }
      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: Exception) {
        promise.reject("E_IMAGE", e.message ?: "Cannot open image", e)
        return@AsyncFunction
      }
      val client = if (script == "devanagari") devanagari else latin
      client.process(image)
        .addOnSuccessListener { result -> promise.resolve(toMap(result, image)) }
        .addOnFailureListener { e -> promise.reject("E_OCR", e.message ?: "Recognition failed", e) }
    }

    OnDestroy {
      try { latin.close() } catch (_: Exception) {}
      try { devanagari.close() } catch (_: Exception) {}
    }
  }

  private fun toMap(result: Text, image: InputImage): Map<String, Any> {
    val lines = mutableListOf<Map<String, Any>>()
    for (block in result.textBlocks) {
      for (line in block.lines) {
        val box = line.boundingBox
        lines.add(
          mapOf(
            "text" to line.text,
            "top" to (box?.top ?: 0),
            "left" to (box?.left ?: 0),
            "width" to (box?.width() ?: 0),
            "height" to (box?.height() ?: 0),
          ),
        )
      }
    }
    return mapOf("text" to result.text, "lines" to lines, "width" to image.width, "height" to image.height)
  }
}
