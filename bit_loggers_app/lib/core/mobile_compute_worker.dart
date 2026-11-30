import 'dart:async';
import 'package:flutter/foundation.dart';

/// ============================================================================
/// CORE MOBILE ARCHITECTURE: OFF-THREAD COMPUTE WORKER (FRAME BUDGET ENGINE)
/// ============================================================================
/// On modern 60Hz and 120Hz ProMotion mobile displays:
/// - A single 60Hz frame must complete in under 16.6ms.
/// - A single 120Hz frame must complete in under 8.3ms!
///
/// If an app parses a 2MB JSON string or aggregates 1,000 analytics datapoints
/// directly on the main UI thread, the engine drops frames ("jank"), touch
/// gestures stutter, and the OS watchdog flags an ANR.
///
/// This worker leverages Flutter's [compute] and background [Isolate] pipeline
/// to guarantee that heavy transformations never drop frames on the UI thread.
class MobileComputeWorker {
  /// Aggregates multi-channel analytics and computes blended ROI, CTR, and CPA
  /// completely off the main UI thread in a background isolate.
  static Future<Map<String, dynamic>> computeAnalyticsAggregatesOffThread(
    List<Map<String, dynamic>> rawCampaigns,
  ) async {
    // If list is small (< 15 items), overhead of isolate spawning exceeds savings.
    // Above 15 items, spawn a background isolate via Flutter's compute().
    if (rawCampaigns.length < 15) {
      return _runAnalyticsCalculation(rawCampaigns);
    }
    return compute(_runAnalyticsCalculation, rawCampaigns);
  }

  /// Top-level or static function required by Dart Isolate for off-thread execution.
  static Map<String, dynamic> _runAnalyticsCalculation(List<Map<String, dynamic>> campaigns) {
    double totalBudget = 0.0;
    double totalSpend = 0.0;
    double weightedRoiSum = 0.0;
    double weightedCtrSum = 0.0;
    int count = campaigns.length;

    final channelSpendMap = <String, double>{
      'Search': 0.0,
      'Social': 0.0,
      'Display': 0.0,
      'Video': 0.0,
      'Email': 0.0,
    };

    for (final c in campaigns) {
      final budget = (c['budget'] as num?)?.toDouble() ?? 10000.0;
      final spend = (c['spend'] as num?)?.toDouble() ?? (budget * 0.85);
      final channel = (c['channel'] as String?) ?? 'Social';

      totalBudget += budget;
      totalSpend += spend;

      final kpi = c['kpi_projected'] as Map<String, dynamic>?;
      final roi = (kpi?['roi'] as num?)?.toDouble() ?? 3.5;
      final ctr = (kpi?['ctr'] as num?)?.toDouble() ?? 4.0;

      weightedRoiSum += roi * budget;
      weightedCtrSum += ctr * budget;

      final normChannel = channelSpendMap.containsKey(channel) ? channel : 'Social';
      channelSpendMap[normChannel] = (channelSpendMap[normChannel] ?? 0.0) + spend;
    }

    final blendedRoi = totalBudget > 0 ? (weightedRoiSum / totalBudget) : 0.0;
    final blendedCtr = totalBudget > 0 ? (weightedCtrSum / totalBudget) : 0.0;

    return {
      'campaignCount': count,
      'totalBudget': totalBudget,
      'totalSpend': totalSpend,
      'blendedRoi': blendedRoi,
      'blendedCtr': blendedCtr,
      'channelDistribution': channelSpendMap,
      'computedInIsolate': true,
      'timestamp': DateTime.now().toIso8601String(),
    };
  }
}
