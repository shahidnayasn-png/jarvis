package com.jarvis.assistant.jarvisnative

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import kotlin.concurrent.thread

class JarvisOcrModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "JarvisOcr"

    private fun resolveUri(uriString: String): Uri {
        return if (uriString.startsWith("content://") || uriString.startsWith("file://")) {
            Uri.parse(uriString)
        } else {
            Uri.fromFile(File(uriString))
        }
    }

    @ReactMethod
    fun extractTextFromImage(fileUri: String, promise: Promise) {
        thread(start = true) {
            try {
                val uri = resolveUri(fileUri)
                val image = InputImage.fromFilePath(reactContext, uri)
                val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                val result = Tasks.await(recognizer.process(image))
                val map = Arguments.createMap().apply {
                    putString("text", result.text ?: "")
                    putInt("blocksCount", result.textBlocks.size)
                }
                recognizer.close()
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("OCR_IMAGE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun extractTextFromPdf(fileUri: String, maxPages: Int, promise: Promise) {
        thread(start = true) {
            var pfd: ParcelFileDescriptor? = null
            var renderer: PdfRenderer? = null
            val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
            try {
                val uri = resolveUri(fileUri)
                pfd = if (uri.scheme == "content") {
                    reactContext.contentResolver.openFileDescriptor(uri, "r")
                } else {
                    ParcelFileDescriptor.open(
                        File(uri.path ?: fileUri),
                        ParcelFileDescriptor.MODE_READ_ONLY
                    )
                }

                if (pfd == null) {
                    promise.reject("OCR_PDF_OPEN_ERROR", "Unable to open PDF descriptor.")
                    return@thread
                }

                renderer = PdfRenderer(pfd)
                val totalPages = renderer.pageCount
                val pagesToProcess = totalPages.coerceAtMost(maxPages.coerceIn(1, 20))
                val sb = StringBuilder()

                for (i in 0 until pagesToProcess) {
                    val page = renderer.openPage(i)
                    val scale = 2
                    val bitmap = Bitmap.createBitmap(
                        (page.width * scale).coerceAtLeast(1),
                        (page.height * scale).coerceAtLeast(1),
                        Bitmap.Config.ARGB_8888
                    )
                    val canvas = Canvas(bitmap)
                    canvas.drawColor(Color.WHITE)
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    page.close()

                    val inputImage = InputImage.fromBitmap(bitmap, 0)
                    val textResult = Tasks.await(recognizer.process(inputImage))
                    bitmap.recycle()

                    if (!textResult.text.isNullOrBlank()) {
                        if (sb.isNotEmpty()) sb.append("\n\n--- Page ${i + 1} ---\n")
                        sb.append(textResult.text)
                    }
                }

                val map = Arguments.createMap().apply {
                    putString("text", sb.toString())
                    putInt("pageCount", totalPages)
                    putInt("processedPages", pagesToProcess)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("OCR_PDF_ERROR", e.message, e)
            } finally {
                try {
                    recognizer.close()
                } catch (_: Exception) {
                }
                try {
                    renderer?.close()
                } catch (_: Exception) {
                }
                try {
                    pfd?.close()
                } catch (_: Exception) {
                }
            }
        }
    }
}
