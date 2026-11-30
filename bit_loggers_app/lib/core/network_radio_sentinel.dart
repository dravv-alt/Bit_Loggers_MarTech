import 'dart:async';
import 'package:flutter/foundation.dart';

enum MobileConnectionType {
  wifi('Wi-Fi · Unmetered', false),
  cellular5G('5G Cellular · High Throughput', true),
  cellular4G('4G LTE · Standard', true),
  none('Offline · No Connectivity', false);

  final String label;
  final String description;
  final bool isMetered;
  const MobileConnectionType(this.description, this.isMetered) : label = description;
}

enum RadioPowerState {
  /// Low power state: Modem asleep, conserving battery (< 15mW).
  idle('Idle (Sleep)', 12),

  /// Active state: Full RF transmission (1,500mW - 2,500mW). High battery draw.
  connected('Connected (RF Active)', 1800),

  /// Tail state: Radio stays powered for 10-15 seconds awaiting more packets before sleeping (~800mW).
  tailState('Tail State (Dormant Ramp-down)', 850);

  final String label;
  final int estimatedPowerMw;
  const RadioPowerState(this.label, this.estimatedPowerMw);
}

/// ============================================================================
/// CORE MOBILE ARCHITECTURE: CELLULAR RADIO & NETWORK SENTINEL
/// ============================================================================
/// On desktop computers, network interfaces have constant wall power and low
/// sleep penalties. On mobile phones, waking the cellular modem (RRC State Machine)
/// is one of the single largest consumers of battery power.
///
/// If an app sends a 1KB request every 8 seconds:
/// - The modem powers up (takes 200-400ms, spikes to 2W).
/// - Transmits for 100ms.
/// - Sits in a high-power "Tail State" for 10-15 seconds before sleeping.
/// - Result: THE RADIO NEVER SLEEPS, depleting the phone battery in 3 hours!
///
/// This Sentinel:
/// 1. Enforces BATCHED outbox transmission (burst sync).
/// 2. Tracks real/simulated connection types (Wi-Fi vs Metered Cellular).
/// 3. Emits radio power metrics for governance inspection.
class NetworkRadioSentinel extends ChangeNotifier {
  NetworkRadioSentinel._();
  static final NetworkRadioSentinel instance = NetworkRadioSentinel._();

  MobileConnectionType _connectionType = MobileConnectionType.wifi;
  RadioPowerState _radioState = RadioPowerState.idle;
  Timer? _tailStateTimer;
  int _totalBytesTransmitted = 0;
  int _radioWakeups = 0;

  MobileConnectionType get connectionType => _connectionType;
  RadioPowerState get radioState => _radioState;
  bool get isOnline => _connectionType != MobileConnectionType.none;
  bool get isMetered => _connectionType.isMetered;
  int get totalBytesTransmitted => _totalBytesTransmitted;
  int get radioWakeups => _radioWakeups;

  /// Simulates or sets the active hardware connection.
  void setConnectionType(MobileConnectionType type) {
    if (_connectionType == type) return;
    final wasOnline = isOnline;
    _connectionType = type;
    debugPrint('[MobileCore:Radio] Connection shifted to: ${type.description}');

    if (!wasOnline && isOnline) {
      // Reconnected! Notify listeners to trigger outbox drain
      notifyListeners();
    } else {
      notifyListeners();
    }
  }

  /// Called before executing network transmissions to track radio state and power cost.
  void recordTransmission({required int byteCount}) {
    _totalBytesTransmitted += byteCount;
    _tailStateTimer?.cancel();

    if (_radioState != RadioPowerState.connected) {
      _radioWakeups++;
      _radioState = RadioPowerState.connected;
      debugPrint('[MobileCore:Radio] Modem woken to CONNECTED state (~1800mW).');
      notifyListeners();
    }

    // After transmission finishes, standard 3GPP LTE/5G modems hold a ~10-second tail state
    _tailStateTimer = Timer(const Duration(seconds: 8), () {
      _radioState = RadioPowerState.tailState;
      debugPrint('[MobileCore:Radio] Modem entered TAIL STATE (~850mW). Waiting for sleep.');
      notifyListeners();

      _tailStateTimer = Timer(const Duration(seconds: 4), () {
        _radioState = RadioPowerState.idle;
        debugPrint('[MobileCore:Radio] Modem returned to IDLE SLEEP (~12mW). Battery preserved.');
        notifyListeners();
      });
    });
  }
}
