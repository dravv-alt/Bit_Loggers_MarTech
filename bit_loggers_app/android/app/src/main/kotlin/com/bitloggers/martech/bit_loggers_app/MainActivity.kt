package com.bitloggers.martech.bit_loggers_app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.speech.RecognizerIntent
import android.util.Base64
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.FileOutputStream
import java.security.KeyStore
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class MainActivity : FlutterActivity() {
    private val channelName = "com.bitloggers.martech/hardware_bridge"
    private val vaultChannelName = "com.bitloggers.martech/secure_vault"
    private val vaultAlias = "cg_secure_vault_aes_v1"
    private val vaultPrefs = "cg_secure_vault_store_v1"

    private val reqPermCode = 4101
    private val reqCamCode = 4102
    private val reqGalleryCode = 4103
    private val reqVoiceCode = 4104

    private var activeResult: MethodChannel.Result? = null
    private var activePermissionKey: String? = null
    private var hardwareChannel: MethodChannel? = null
    private var pendingDeepLink: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (intent?.action == Intent.ACTION_VIEW) {
            pendingDeepLink = intent?.dataString
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val uri = intent.dataString
        if (!uri.isNullOrEmpty()) {
            pendingDeepLink = uri
            hardwareChannel?.invokeMethod("onDeepLink", uri)
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        hardwareChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, channelName)
        hardwareChannel?.setMethodCallHandler { call, result ->
                when (call.method) {
                    "getInitialDeepLink" -> {
                        val link = pendingDeepLink
                        pendingDeepLink = null
                        result.success(link)
                    }
                    "checkPermission" -> {
                        val key = call.argument<String>("type") ?: ""
                        result.success(evaluatePermission(key))
                    }
                    "requestPermission" -> {
                        val key = call.argument<String>("type") ?: ""
                        beginPermissionRequest(key, result)
                    }
                    "openAppSettings" -> {
                        val settingsIntent = Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", packageName, null)
                        )
                        startActivity(settingsIntent)
                        result.success(null)
                    }
                    "captureCameraCreative" -> launchIntentSafely(
                        Intent(MediaStore.ACTION_IMAGE_CAPTURE),
                        reqCamCode,
                        result
                    )
                    "pickGalleryImage" -> {
                        val pickIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
                            type = "image/*"
                            addCategory(Intent.CATEGORY_OPENABLE)
                        }
                        launchIntentSafely(pickIntent, reqGalleryCode, result)
                    }
                    "dictateVoiceBrief" -> {
                        val voiceIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                            putExtra(
                                RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                                RecognizerIntent.LANGUAGE_MODEL_FREE_FORM
                            )
                            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
                            putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak campaign brief")
                        }
                        launchIntentSafely(voiceIntent, reqVoiceCode, result)
                    }
                    else -> result.notImplemented()
                }
            }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, vaultChannelName)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "readSecret" -> {
                        val key = call.argument<String>("key") ?: ""
                        result.success(readEncryptedVault(key))
                    }
                    "writeSecret" -> {
                        val key = call.argument<String>("key") ?: ""
                        val value = call.argument<String>("value") ?: ""
                        writeEncryptedVault(key, value)
                        result.success(null)
                    }
                    "deleteSecret" -> {
                        val key = call.argument<String>("key") ?: ""
                        getSharedPreferences(vaultPrefs, MODE_PRIVATE).edit().remove(key).apply()
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun getOrCreateAesKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = ks.getEntry(vaultAlias, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val spec = KeyGenParameterSpec.Builder(
            vaultAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        gen.init(spec)
        return gen.generateKey()
    }

    private fun writeEncryptedVault(key: String, plaintext: String) {
        if (key.isEmpty()) return
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateAesKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext.toByteArray(Charsets.UTF_8))
        val payload = ByteArray(iv.size + ciphertext.size)
        System.arraycopy(iv, 0, payload, 0, iv.size)
        System.arraycopy(ciphertext, 0, payload, iv.size, ciphertext.size)
        val encoded = Base64.encodeToString(payload, Base64.NO_WRAP)
        getSharedPreferences(vaultPrefs, MODE_PRIVATE).edit().putString(key, encoded).apply()
    }

    private fun readEncryptedVault(key: String): String? {
        if (key.isEmpty()) return null
        val encoded = getSharedPreferences(vaultPrefs, MODE_PRIVATE).getString(key, null) ?: return null
        return try {
            val payload = Base64.decode(encoded, Base64.NO_WRAP)
            if (payload.size <= 12) return null
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            val spec = GCMParameterSpec(128, payload, 0, 12)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateAesKey(), spec)
            val decoded = cipher.doFinal(payload, 12, payload.size - 12)
            String(decoded, Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    private fun launchIntentSafely(intent: Intent, code: Int, result: MethodChannel.Result) {
        if (activeResult != null) {
            result.error("BUSY", "Another hardware request is already active.", null)
            return
        }
        if (intent.resolveActivity(packageManager) == null) {
            result.error("UNAVAILABLE", "Target device handler unavailable.", null)
            return
        }
        activeResult = result
        startActivityForResult(intent, code)
    }

    private fun permissionsFor(key: String): Array<String> = when (key) {
        "camera" -> arrayOf(Manifest.permission.CAMERA)
        "microphone" -> arrayOf(Manifest.permission.RECORD_AUDIO)
        "notifications" ->
            if (Build.VERSION.SDK_INT >= 33) arrayOf("android.permission.POST_NOTIFICATIONS")
            else emptyArray()
        "photos" -> when {
            Build.VERSION.SDK_INT >= 34 -> arrayOf(
                "android.permission.READ_MEDIA_IMAGES",
                "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"
            )
            Build.VERSION.SDK_INT >= 33 -> arrayOf("android.permission.READ_MEDIA_IMAGES")
            else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        else -> emptyArray()
    }

    private fun hasGrant(perm: String): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
            checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED

    private fun evaluatePermission(key: String): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return "granted"
        if (key == "photos" && Build.VERSION.SDK_INT >= 34) {
            if (hasGrant("android.permission.READ_MEDIA_IMAGES")) return "granted"
            if (hasGrant("android.permission.READ_MEDIA_VISUAL_USER_SELECTED")) return "limited"
        }
        val list = permissionsFor(key)
        if (list.isEmpty()) return "granted"
        if (list.all { hasGrant(it) }) return "granted"

        val prefs = getSharedPreferences("cg_perm_prefs", MODE_PRIVATE)
        val askedBefore = prefs.getBoolean("asked_$key", false)
        val primary = list.first()
        return when {
            shouldShowRequestPermissionRationale(primary) -> "denied"
            askedBefore -> "permanently_denied"
            else -> "not_determined"
        }
    }

    private fun beginPermissionRequest(key: String, result: MethodChannel.Result) {
        val current = evaluatePermission(key)
        if (current == "granted" || current == "limited") {
            result.success(current)
            return
        }
        if (activeResult != null) {
            result.error("BUSY", "Permission dialog already visible.", null)
            return
        }
        val perms = permissionsFor(key)
        if (perms.isEmpty() || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            result.success("granted")
            return
        }
        getSharedPreferences("cg_perm_prefs", MODE_PRIVATE)
            .edit()
            .putBoolean("asked_$key", true)
            .apply()

        activeResult = result
        activePermissionKey = key
        requestPermissions(perms, reqPermCode)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == reqPermCode) {
            val cb = activeResult
            val key = activePermissionKey ?: ""
            activeResult = null
            activePermissionKey = null
            cb?.success(evaluatePermission(key))
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != reqCamCode && requestCode != reqGalleryCode && requestCode != reqVoiceCode) {
            return
        }
        val cb = activeResult
        activeResult = null
        if (cb == null) return

        if (resultCode != RESULT_OK || data == null) {
            cb.success(null)
            return
        }

        when (requestCode) {
            reqVoiceCode -> {
                val matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
                cb.success(matches?.firstOrNull())
            }
            reqCamCode -> {
                @Suppress("DEPRECATION")
                val bmp = data.extras?.get("data") as? Bitmap
                if (bmp == null) {
                    cb.success(null)
                } else {
                    val out = File(cacheDir, "cg_cam_${System.currentTimeMillis()}.jpg")
                    FileOutputStream(out).use { bmp.compress(Bitmap.CompressFormat.JPEG, 88, it) }
                    val w = bmp.width
                    val h = bmp.height
                    bmp.recycle()
                    cb.success(
                        mapOf(
                            "name" to "Camera Capture",
                            "path" to out.absolutePath,
                            "width" to w,
                            "height" to h,
                            "savedMemoryMb" to 0.0
                        )
                    )
                }
            }
            reqGalleryCode -> {
                val uri = data.data
                if (uri == null) {
                    cb.success(null)
                } else {
                    cb.success(decodeDownsampledUri(uri))
                }
            }
        }
    }

    private fun decodeDownsampledUri(uri: Uri): Map<String, Any>? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        val origW = bounds.outWidth
        val origH = bounds.outHeight
        if (origW <= 0 || origH <= 0) return null

        var sample = 1
        while ((origW / sample) > 1280 || (origH / sample) > 1280) {
            sample *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
        val scaled = contentResolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, decodeOpts)
        } ?: return null

        val out = File(cacheDir, "cg_gal_${System.currentTimeMillis()}.jpg")
        FileOutputStream(out).use { scaled.compress(Bitmap.CompressFormat.JPEG, 86, it) }
        val outW = scaled.width
        val outH = scaled.height
        scaled.recycle()

        val origRamMb = (origW.toDouble() * origH * 4.0) / (1024.0 * 1024.0)
        val newRamMb = (outW.toDouble() * outH * 4.0) / (1024.0 * 1024.0)
        val savedMb = ((origRamMb - newRamMb).coerceAtLeast(0.0) * 10.0).toInt() / 10.0

        return mapOf(
            "name" to "Gallery Creative",
            "path" to out.absolutePath,
            "width" to outW,
            "height" to outH,
            "savedMemoryMb" to savedMb
        )
    }
}
