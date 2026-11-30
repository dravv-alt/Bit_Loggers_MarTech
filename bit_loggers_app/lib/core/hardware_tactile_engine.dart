import 'dart:async';
import 'package:flutter/services.dart';

/// ============================================================================
/// CORE MOBILE ARCHITECTURE: HARDWARE TACTILE HAPTIC ENGINE
/// ============================================================================
/// On mobile devices, tactile physical feedback bridges the digital UI to
/// the physical device, providing sensory confirmation of user actions.
///
/// Implements the complete Apple Human Interface Guidelines (HIG) and
/// Android Material 3 tactile vocabulary using the device's Taptic Engine
/// or Linear Resonant Actuator (LRA):
/// - Selection ticks for continuous scrubbers and tabs.
/// - Snap pulses for state machine transitions.
/// - Heavy impacts for destructive or critical state locks.
/// - Warning and success multi-pulse waveforms.
class HardwareTactileEngine {
  HardwareTactileEngine._();
  static final HardwareTactileEngine instance = HardwareTactileEngine._();

  bool _hapticsEnabled = true;
  bool get hapticsEnabled => _hapticsEnabled;

  void setHapticsEnabled(bool enabled) {
    _hapticsEnabled = enabled;
  }

  /// Subtle click for navigation tab changes, segmented controls, and wheel pickers.
  Future<void> selectionTick() async {
    if (!_hapticsEnabled) return;
    await HapticFeedback.selectionClick();
  }

  /// Light mechanical pulse confirming chip selection or switch toggling.
  Future<void> softConfirmation() async {
    if (!_hapticsEnabled) return;
    await HapticFeedback.lightImpact();
  }

  /// Solid tactile snap confirming a state machine transition
  /// (e.g. Submitting a brief, Moving a card into Awaiting Review).
  Future<void> stateTransitionSnap() async {
    if (!_hapticsEnabled) return;
    await HapticFeedback.mediumImpact();
  }

  /// Heavy tactile impact for critical locks (e.g. Locking a production flight window).
  Future<void> destructiveOrCriticalImpact() async {
    if (!_hapticsEnabled) return;
    await HapticFeedback.heavyImpact();
  }

  /// Warning buzz: Double pulse alerting the user to an invariant rejection
  /// (e.g. Owner self-approval blocked, or edit lease held by another user).
  Future<void> warningBuzz() async {
    if (!_hapticsEnabled) return;
    await HapticFeedback.mediumImpact();
    await Future.delayed(const Duration(milliseconds: 70));
    await HapticFeedback.mediumImpact();
  }

  /// Success burst: Triple rhythmic pulse celebrating a successful flight signoff.
  Future<void> successBurst() async {
    if (!_hapticsEnabled) return;
    await HapticFeedback.lightImpact();
    await Future.delayed(const Duration(milliseconds: 60));
    await HapticFeedback.mediumImpact();
    await Future.delayed(const Duration(milliseconds: 80));
    await HapticFeedback.lightImpact();
  }
}
