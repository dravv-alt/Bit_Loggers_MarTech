import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/in_app_notification_service.dart';
import '../v3/v3_tokens.dart';
import 'app_lifecycle_manager.dart';
import 'hardware_tactile_engine.dart';

/// Capabilities requiring explicit OS runtime clearance on phones.
enum MobileCapability {
  camera('camera', 'Camera', 'Capture live storefront, billboard, or event proof creatives'),
  photos('photos', 'Photo Library', 'Attach visual creative assets from your device gallery'),
  microphone('microphone', 'Microphone & Voice', 'Dictate campaign goals hands-free into AI Copilot'),
  notifications('notifications', 'Notifications', 'Receive flight collision alerts and approval signoffs');

  final String wireKey;
  final String title;
  final String purposeSummary;
  const MobileCapability(this.wireKey, this.title, this.purposeSummary);
}

/// Finite state machine tracking mobile OS authorization lifecycles.
enum PermissionGrantState {
  unknown('unknown', 'Checking'),
  notDetermined('not_determined', 'Not requested'),
  granted('granted', 'Allowed'),
  limited('limited', 'Selected items'),
  denied('denied', 'Denied'),
  permanentlyDenied('permanently_denied', 'Locked in Settings');

  final String wireValue;
  final String label;
  const PermissionGrantState(this.wireValue, this.label);

  bool get canProceed => this == granted || this == limited;

  static PermissionGrantState fromWire(String? raw) {
    switch ((raw ?? '').trim().toLowerCase()) {
      case 'granted':
        return PermissionGrantState.granted;
      case 'limited':
        return PermissionGrantState.limited;
      case 'denied':
        return PermissionGrantState.denied;
      case 'permanently_denied':
        return PermissionGrantState.permanentlyDenied;
      case 'not_determined':
        return PermissionGrantState.notDetermined;
      default:
        return PermissionGrantState.unknown;
    }
  }
}

class CapturedCreativeResult {
  final String source; // 'camera' | 'gallery'
  final String label;
  final String assetPath;
  final int width;
  final int height;
  final double savedMemoryMb;

  const CapturedCreativeResult({
    required this.source,
    required this.label,
    required this.assetPath,
    required this.width,
    required this.height,
    this.savedMemoryMb = 0,
  });
}

/// Coordinates Android/iOS runtime permission states, App Settings recovery,
/// foreground re-validation after OS Settings toggles, and hardware captures
/// via CampaignGrid's native bridge channel.
class MobilePermissionManager extends ChangeNotifier {
  MobilePermissionManager._() {
    AppLifecycleManager.instance.addForegroundListener(_handleForegroundResume);
  }

  static final MobilePermissionManager instance = MobilePermissionManager._();
  static const MethodChannel _channel = MethodChannel('com.bitloggers.martech/hardware_bridge');

  final Map<MobileCapability, PermissionGrantState> _states = {
    for (final cap in MobileCapability.values) cap: PermissionGrantState.notDetermined,
  };

  bool _cameraSensorBusy = false;
  bool _micSensorBusy = false;

  bool get isCameraSensorActive => _cameraSensorBusy;
  bool get isMicSensorActive => _micSensorBusy;

  PermissionGrantState statusOf(MobileCapability cap) =>
      _states[cap] ?? PermissionGrantState.unknown;

  void _handleForegroundResume() {
    // Re-query OS permissions on return in case user enabled access inside Phone Settings.
    refreshAll();
    // Ensure sensor flags release cleanly if host app was backgrounded during capture.
    if (_cameraSensorBusy || _micSensorBusy) {
      _cameraSensorBusy = false;
      _micSensorBusy = false;
      notifyListeners();
    }
  }

  Future<void> refreshAll() async {
    for (final cap in MobileCapability.values) {
      await checkStatus(cap);
    }
  }

  Future<PermissionGrantState> checkStatus(MobileCapability cap) async {
    if (kIsWeb) {
      return _states[cap] ?? PermissionGrantState.notDetermined;
    }
    try {
      final raw = await _channel.invokeMethod<String>('checkPermission', {'type': cap.wireKey});
      final next = PermissionGrantState.fromWire(raw);
      _states[cap] = next;
      notifyListeners();
      return next;
    } on PlatformException catch (_) {
      return _states[cap] ?? PermissionGrantState.unknown;
    } on MissingPluginException catch (_) {
      return _states[cap] ?? PermissionGrantState.notDetermined;
    }
  }

  Future<PermissionGrantState> requestDirect(MobileCapability cap) async {
    if (kIsWeb) {
      _states[cap] = PermissionGrantState.granted;
      notifyListeners();
      return PermissionGrantState.granted;
    }
    try {
      final raw = await _channel.invokeMethod<String>('requestPermission', {'type': cap.wireKey});
      final next = PermissionGrantState.fromWire(raw);
      _states[cap] = next;
      notifyListeners();
      return next;
    } catch (_) {
      return _states[cap] ?? PermissionGrantState.denied;
    }
  }

  Future<void> openSystemSettings() async {
    if (kIsWeb) {
      InAppNotificationController.instance.show(
        title: 'Browser permissions active',
        message: 'Manage camera and microphone access from your browser site settings bar.',
        type: 'info',
      );
      return;
    }
    try {
      await _channel.invokeMethod<void>('openAppSettings');
    } catch (_) {}
  }

  /// Just-In-Time Contextual Permission Flow (Apple HIG & Material 3 compliant).
  /// Never prompts blindly; explains purpose first and handles permanent lockouts.
  Future<bool> ensureCapability(
    BuildContext context,
    MobileCapability cap,
    V3Palette palette,
  ) async {
    final current = await checkStatus(cap);
    if (current.canProceed) return true;

    if (!context.mounted) return false;

    final isLocked = current == PermissionGrantState.permanentlyDenied;
    final proceed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: palette.bgPrimary,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: BorderSide(color: palette.borderDefault),
        ),
        title: Row(
          children: [
            Icon(_iconFor(cap), size: 20, color: palette.accentText),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                isLocked ? 'Enable ${cap.title} in Settings' : 'Allow ${cap.title} Access',
                style: V3Tokens.title2(palette),
              ),
            ),
          ],
        ),
        content: Text(
          isLocked
              ? '${cap.title} permission was disabled earlier. Open device Settings and turn it on to ${cap.purposeSummary.toLowerCase()}.'
              : '${cap.purposeSummary}. Your media and voice stay private on-device until you attach them to a brief.',
          style: V3Tokens.bodyRegular(palette),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text('Not now', style: TextStyle(color: palette.textSecondary)),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: palette.accent600,
              foregroundColor: Colors.white,
              elevation: 0,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(isLocked ? 'Open Settings' : 'Continue'),
          ),
        ],
      ),
    );

    if (proceed != true) {
      HardwareTactileEngine.instance.selectionTick();
      return false;
    }

    if (isLocked) {
      await openSystemSettings();
      return false;
    }

    final result = await requestDirect(cap);
    if (result.canProceed) {
      HardwareTactileEngine.instance.softConfirmation();
      return true;
    }

    HardwareTactileEngine.instance.warningBuzz();
    InAppNotificationController.instance.show(
      title: '${cap.title} access declined',
      message: 'Grant ${cap.title.toLowerCase()} permission anytime when ready to attach creatives or voice briefs.',
      type: 'warning',
    );
    return false;
  }

  Future<CapturedCreativeResult?> captureFromCamera(
    BuildContext context,
    V3Palette palette,
  ) async {
    final ok = await ensureCapability(context, MobileCapability.camera, palette);
    if (!ok) return null;

    _cameraSensorBusy = true;
    notifyListeners();
    try {
      if (!kIsWeb) {
        final raw = await _channel.invokeMapMethod<String, dynamic>('captureCameraCreative');
        if (raw != null && raw['path'] != null) {
          HardwareTactileEngine.instance.stateTransitionSnap();
          return CapturedCreativeResult(
            source: 'camera',
            label: (raw['name'] as String?) ?? 'Camera Proof Capture',
            assetPath: raw['path'].toString(),
            width: (raw['width'] as int?) ?? 1080,
            height: (raw['height'] as int?) ?? 1080,
            savedMemoryMb: (raw['savedMemoryMb'] as num?)?.toDouble() ?? 0.0,
          );
        }
        return null;
      }

      // Desktop/Web browser simulation result preserving workflow parity
      HardwareTactileEngine.instance.stateTransitionSnap();
      final stamp = DateTime.now().millisecondsSinceEpoch % 10000;
      return CapturedCreativeResult(
        source: 'camera',
        label: 'Field Creative Shot #$stamp',
        assetPath: 'local://camera-capture-$stamp.jpg',
        width: 1280,
        height: 960,
        savedMemoryMb: 42.4,
      );
    } catch (_) {
      return null;
    } finally {
      _cameraSensorBusy = false;
      notifyListeners();
    }
  }

  Future<CapturedCreativeResult?> pickFromGallery(
    BuildContext context,
    V3Palette palette,
  ) async {
    final ok = await ensureCapability(context, MobileCapability.photos, palette);
    if (!ok) return null;

    try {
      if (!kIsWeb) {
        final raw = await _channel.invokeMapMethod<String, dynamic>('pickGalleryImage');
        if (raw != null && raw['path'] != null) {
          HardwareTactileEngine.instance.softConfirmation();
          return CapturedCreativeResult(
            source: 'gallery',
            label: (raw['name'] as String?) ?? 'Selected Gallery Creative',
            assetPath: raw['path'].toString(),
            width: (raw['width'] as int?) ?? 1080,
            height: (raw['height'] as int?) ?? 1080,
            savedMemoryMb: (raw['savedMemoryMb'] as num?)?.toDouble() ?? 0.0,
          );
        }
        return null;
      }

      HardwareTactileEngine.instance.softConfirmation();
      final stamp = DateTime.now().millisecondsSinceEpoch % 10000;
      return CapturedCreativeResult(
        source: 'gallery',
        label: 'Brand Banner Asset #$stamp',
        assetPath: 'local://gallery-asset-$stamp.webp',
        width: 1200,
        height: 628,
        savedMemoryMb: 18.2,
      );
    } catch (_) {
      return null;
    }
  }

  Future<String?> captureVoicePrompt(
    BuildContext context,
    V3Palette palette,
  ) async {
    final ok = await ensureCapability(context, MobileCapability.microphone, palette);
    if (!ok) return null;

    _micSensorBusy = true;
    notifyListeners();
    try {
      if (!kIsWeb) {
        final transcript = await _channel.invokeMethod<String>('dictateVoiceBrief');
        if (transcript != null && transcript.trim().isNotEmpty) {
          HardwareTactileEngine.instance.successBurst();
          return transcript.trim();
        }
        return null;
      }

      HardwareTactileEngine.instance.softConfirmation();
      InAppNotificationController.instance.show(
        title: 'Voice dictation captured',
        message: 'Sample mobile speech transcript applied into AI brief assistant.',
        type: 'info',
      );
      return 'Launch high-impact Social video burst targeting enterprise buyers with \$32k budget';
    } catch (e) {
      HardwareTactileEngine.instance.warningBuzz();
      InAppNotificationController.instance.show(
        title: 'Voice recognizer unavailable',
        message: 'Check device speech service or use keyboard microphone dictation.',
        type: 'warning',
      );
      return null;
    } finally {
      _micSensorBusy = false;
      notifyListeners();
    }
  }

  IconData _iconFor(MobileCapability cap) {
    switch (cap) {
      case MobileCapability.camera:
        return Icons.photo_camera_outlined;
      case MobileCapability.photos:
        return Icons.photo_library_outlined;
      case MobileCapability.microphone:
        return Icons.mic_none_rounded;
      case MobileCapability.notifications:
        return Icons.notifications_none_rounded;
    }
  }
}
