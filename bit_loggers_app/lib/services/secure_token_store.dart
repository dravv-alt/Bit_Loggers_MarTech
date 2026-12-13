import 'dart:convert';
import 'package:flutter/services.dart';

/// Persisted authentication token bundle stored inside OS-level secure storage:
/// - Android: AndroidKeyStore AES-256-GCM encrypted vault (`MainActivity.kt`)
/// - iOS: Keychain Services (`kSecAttrAccessibleAfterFirstUnlock`) (`AppDelegate.swift`)
class StoredAuthTokens {
  final String accessToken;
  final String refreshToken;
  final String? activeOrgId;
  final String? userId;
  final String? expiresAtIso;

  const StoredAuthTokens({
    required this.accessToken,
    required this.refreshToken,
    this.activeOrgId,
    this.userId,
    this.expiresAtIso,
  });

  bool get hasTokens => accessToken.isNotEmpty && refreshToken.isNotEmpty;

  bool get isExpiredOrExpiringSoon {
    if (expiresAtIso == null || expiresAtIso!.isEmpty) return false;
    final exp = DateTime.tryParse(expiresAtIso!);
    if (exp == null) return false;
    return exp.isBefore(DateTime.now().toUtc().add(const Duration(seconds: 45)));
  }

  Map<String, dynamic> toJson() => {
        'accessToken': accessToken,
        'refreshToken': refreshToken,
        'activeOrgId': activeOrgId,
        'userId': userId,
        'expiresAtIso': expiresAtIso,
      };

  factory StoredAuthTokens.fromJson(Map<String, dynamic> json) {
    return StoredAuthTokens(
      accessToken: json['accessToken']?.toString() ?? '',
      refreshToken: json['refreshToken']?.toString() ?? '',
      activeOrgId: json['activeOrgId']?.toString(),
      userId: json['userId']?.toString(),
      expiresAtIso: json['expiresAtIso']?.toString(),
    );
  }
}

/// Abstract token persistence interface so production runs against hardware-backed
/// keychains while unit and widget tests remain fast and deterministic.
abstract class TokenStore {
  Future<StoredAuthTokens?> read();
  Future<void> write(StoredAuthTokens tokens);
  Future<void> clear();
}

/// Platform MethodChannel store backed by AndroidKeyStore (AES-256-GCM) and iOS Keychain,
/// with clean in-memory session fallback when running headless on desktop/web previews.
class NativeSecureTokenStore implements TokenStore {
  static const MethodChannel _channel =
      MethodChannel('com.bitloggers.martech/secure_vault');
  static const String _storageKey = 'cg_auth_session_bundle_v1';

  StoredAuthTokens? _memoryFallback;

  @override
  Future<StoredAuthTokens?> read() async {
    try {
      final raw = await _channel.invokeMethod<String>(
        'readSecret',
        <String, dynamic>{'key': _storageKey},
      );
      if (raw == null || raw.isEmpty) return _memoryFallback;
      final decoded = jsonDecode(raw);
      if (decoded is! Map) return _memoryFallback;
      final bundle = StoredAuthTokens.fromJson(Map<String, dynamic>.from(decoded));
      if (bundle.hasTokens) {
        _memoryFallback = bundle;
        return bundle;
      }
      return null;
    } on MissingPluginException {
      return _memoryFallback;
    } on PlatformException {
      return _memoryFallback;
    } catch (_) {
      return _memoryFallback;
    }
  }

  @override
  Future<void> write(StoredAuthTokens tokens) async {
    _memoryFallback = tokens;
    try {
      await _channel.invokeMethod<void>(
        'writeSecret',
        <String, dynamic>{
          'key': _storageKey,
          'value': jsonEncode(tokens.toJson()),
        },
      );
    } on MissingPluginException {
      // Unsupported host preview keeps session safely in memory only.
    } catch (_) {}
  }

  @override
  Future<void> clear() async {
    _memoryFallback = null;
    try {
      await _channel.invokeMethod<void>(
        'deleteSecret',
        <String, dynamic>{'key': _storageKey},
      );
    } on MissingPluginException {
      // No-op in headless/test hosts.
    } catch (_) {}
  }
}

/// Deterministic in-memory token store for isolated unit & widget tests.
class InMemoryTokenStore implements TokenStore {
  StoredAuthTokens? _value;

  InMemoryTokenStore([this._value]);

  @override
  Future<StoredAuthTokens?> read() async => _value;

  @override
  Future<void> write(StoredAuthTokens tokens) async {
    _value = tokens;
  }

  @override
  Future<void> clear() async {
    _value = null;
  }
}
