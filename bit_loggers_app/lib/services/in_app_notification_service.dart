import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

enum NotificationSeverity {
  info('info', 'blue'),
  success('success', 'lime'),
  warning('warning', 'yellow'),
  error('error', 'rose');

  final String wireValue;
  final String tone;
  const NotificationSeverity(this.wireValue, this.tone);

  static NotificationSeverity fromRaw(String? raw) {
    switch ((raw ?? 'info').trim().toLowerCase()) {
      case 'success':
      case 'ok':
        return NotificationSeverity.success;
      case 'warning':
      case 'warn':
        return NotificationSeverity.warning;
      case 'error':
      case 'danger':
      case 'failure':
        return NotificationSeverity.error;
      default:
        return NotificationSeverity.info;
    }
  }
}

class InAppNotificationItem {
  final String id;
  final String title;
  final String message;
  final NotificationSeverity severity;
  final String? campaignId;
  final DateTime createdAt;
  final Duration duration;
  final VoidCallback? onTap;

  InAppNotificationItem({
    required this.id,
    required this.title,
    required this.message,
    required this.severity,
    this.campaignId,
    DateTime? createdAt,
    this.duration = const Duration(milliseconds: 4500),
    this.onTap,
  }) : createdAt = createdAt ?? DateTime.now();

  String get tone => severity.tone;
}

/// Centralized In-App Notification & Haptic Feedback Controller.
/// Controls slide/fade physics, tactile vibrations, auto-dismiss timers,
/// and queue management across all mobile and web views.
class InAppNotificationController extends ChangeNotifier {
  InAppNotificationController._();
  static final InAppNotificationController instance = InAppNotificationController._();

  final List<InAppNotificationItem> _queue = [];
  final Map<String, Timer> _dismissTimers = {};

  List<InAppNotificationItem> get activeNotifications => List.unmodifiable(_queue);

  /// Post a new animated notification banner.
  /// Automatically fires tactile haptic feedback on mobile devices.
  void show({
    required String title,
    required String message,
    String type = 'info',
    String? campaignId,
    Duration duration = const Duration(milliseconds: 4500),
    VoidCallback? onTap,
    bool enableHaptics = true,
  }) {
    final severity = NotificationSeverity.fromRaw(type);

    // Mobile tactile feedback
    if (enableHaptics) {
      if (severity == NotificationSeverity.error) {
        HapticFeedback.heavyImpact();
      } else if (severity == NotificationSeverity.warning) {
        HapticFeedback.mediumImpact();
      } else {
        HapticFeedback.lightImpact();
      }
    }

    final id = 'notif-${DateTime.now().microsecondsSinceEpoch}';
    final item = InAppNotificationItem(
      id: id,
      title: title,
      message: message,
      severity: severity,
      campaignId: campaignId,
      duration: duration,
      onTap: onTap,
    );

    // Keep up to 2 active in-app banners on mobile to avoid viewport overflow
    _queue.insert(0, item);
    while (_queue.length > 2) {
      final removed = _queue.removeLast();
      _dismissTimers[removed.id]?.cancel();
      _dismissTimers.remove(removed.id);
    }

    _dismissTimers[id] = Timer(duration, () {
      dismiss(id);
    });

    notifyListeners();
  }

  void dismiss(String id) {
    _dismissTimers[id]?.cancel();
    _dismissTimers.remove(id);
    final countBefore = _queue.length;
    _queue.removeWhere((item) => item.id == id);
    if (_queue.length != countBefore) {
      notifyListeners();
    }
  }

  void clearAll() {
    for (final timer in _dismissTimers.values) {
      timer.cancel();
    }
    _dismissTimers.clear();
    _queue.clear();
    notifyListeners();
  }
}
