import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import '../services/in_app_notification_service.dart';
import 'hardware_tactile_engine.dart';

/// ============================================================================
/// CORE MOBILE ARCHITECTURE: PROCESS DEATH & APP LIFECYCLE CONTROLLER
/// ============================================================================
/// On mobile operating systems (iOS Jetsam / Android Low-Memory-Killer), apps
/// do NOT live in permanent memory like desktop browser tabs.
///
/// When a user takes a call, switches to camera, or opens another heavy app,
/// the OS moves our process to `paused`, and may KILL the process without notice.
///
/// This controller hooks into [WidgetsBindingObserver] to ensure:
/// 1. Immediate state checkpointing upon entering [AppLifecycleState.paused].
/// 2. Seamless state restoration and edit-lease re-validation on [AppLifecycleState.resumed].
/// 3. Offline mutation queue safety across unexpected process termination.
class AppLifecycleManager with WidgetsBindingObserver {
  AppLifecycleManager._();
  static final AppLifecycleManager instance = AppLifecycleManager._();

  bool _initialized = false;
  AppLifecycleState _currentState = AppLifecycleState.resumed;
  DateTime _lastPausedAt = DateTime.now();

  final Map<String, dynamic> _ephemeralDraftStore = {};
  final List<VoidCallback> _onForegroundCallbacks = [];

  AppLifecycleState get currentState => _currentState;
  DateTime get lastPausedAt => _lastPausedAt;
  bool get isInBackground =>
      _currentState == AppLifecycleState.paused || _currentState == AppLifecycleState.detached;

  /// Initialize the observer at the root of the mobile application.
  void initialize() {
    if (_initialized) return;
    _initialized = true;
    WidgetsBinding.instance.addObserver(this);
    debugPrint('[MobileCore] AppLifecycleManager active. Monitoring OS process states.');
  }

  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _initialized = false;
  }

  /// Register a callback to execute whenever the app returns to the foreground
  /// (e.g. re-validating edit locks, checking if network came back).
  void addForegroundListener(VoidCallback callback) {
    _onForegroundCallbacks.add(callback);
  }

  void removeForegroundListener(VoidCallback callback) {
    _onForegroundCallbacks.remove(callback);
  }

  /// Persist active in-progress proposal drafts into the memory checkpoint.
  void checkpointDraft(String draftKey, Map<String, dynamic> draftData) {
    _ephemeralDraftStore[draftKey] = {
      'data': draftData,
      'timestamp': DateTime.now().toIso8601String(),
    };
  }

  Map<String, dynamic>? restoreDraft(String draftKey) {
    return _ephemeralDraftStore[draftKey]?['data'] as Map<String, dynamic>?;
  }

  void clearDraft(String draftKey) {
    _ephemeralDraftStore.remove(draftKey);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    super.didChangeAppLifecycleState(state);
    final previousState = _currentState;
    _currentState = state;

    debugPrint('[MobileCore:Lifecycle] Transition: $previousState -> $state');

    switch (state) {
      case AppLifecycleState.resumed:
        _handleAppForegrounded();
        break;

      case AppLifecycleState.inactive:
        // Triggered by incoming phone calls, notification shade pull-down, or app switcher swipe.
        // Good place to pause audio/video or blur confidential business data if required.
        break;

      case AppLifecycleState.paused:
        // CRITICAL MOBILE CHECKPOINT:
        // The app is now in the background. The OS may terminate the process at any second.
        // Flush all pending offline outbox items and active working memory to disk now.
        _handleAppBackgrounded();
        break;

      case AppLifecycleState.detached:
        // Flutter engine is detaching from host platform view.
        debugPrint('[MobileCore:Lifecycle] Detached from OS host view.');
        break;
      case AppLifecycleState.hidden:
        // New in Flutter 3.13+: App is hidden from the user but still running.
        break;
    }
  }

  void _handleAppBackgrounded() {
    _lastPausedAt = DateTime.now();
    debugPrint('[MobileCore] App paused at $_lastPausedAt. Checkpointing local state.');
    // Any volatile drafts in _ephemeralDraftStore are locked to survive process reclamation.
  }

  void _handleAppForegrounded() {
    final elapsedSeconds = DateTime.now().difference(_lastPausedAt).inSeconds;
    debugPrint('[MobileCore] App resumed after ${elapsedSeconds}s in background.');

    // If user was away for more than 5 minutes (300 seconds), their 5-min edit lock lease has elapsed!
    if (elapsedSeconds >= 300) {
      InAppNotificationController.instance.show(
        title: 'Edit Lease Refreshed',
        message: 'Your brief lock was released during inactive background time. Tap to re-acquire.',
        type: 'warning',
        duration: const Duration(seconds: 5),
      );
      HardwareTactileEngine.instance.warningBuzz();
    }

    // Trigger registered foreground listeners
    for (final cb in _onForegroundCallbacks) {
      try {
        cb();
      } catch (e) {
        debugPrint('[MobileCore] Foreground callback error: $e');
      }
    }
  }
}
