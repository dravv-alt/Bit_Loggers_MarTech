import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../state/campaign_state_machine.dart';
import 'v2_components.dart';
import 'v2_tokens.dart';
import 'v2_utility_chrome.dart';

/// V2 System Verification Suite (Backend Integrity + Client State Invariants) in Perforated Ledger style.
class V2VerificationScreen extends StatefulWidget {
  final ApiService api;

  const V2VerificationScreen({super.key, required this.api});

  @override
  State<V2VerificationScreen> createState() => _V2VerificationScreenState();
}

class _V2VerificationScreenState extends State<V2VerificationScreen> {
  bool _running = false;
  String _categoryFilter = 'all';
  Map<String, dynamic>? _report;

  @override
  void initState() {
    super.initState();
    _runChecks();
  }

  Future<void> _runChecks() async {
    setState(() => _running = true);
    try {
      final res = await widget.api.runTests();
      if (!mounted) return;
      setState(() {
        _report = res;
        _running = false;
      });
    } catch (_) {
      final localReport = CampaignStateMachine.runClientSelfTests();
      if (!mounted) return;
      setState(() {
        _report = localReport;
        _running = false;
      });
    }
  }

  String _friendlyCategory(String qaRaw) {
    if (qaRaw.contains('QA-03')) return 'Access & Audit';
    if (qaRaw.contains('QA-02')) return 'Reliability';
    return 'Data Integrity';
  }

  bool _matchesCategory(Map item) {
    final qa = (item['qa'] ?? '').toString();
    switch (_categoryFilter) {
      case 'consistency':
        return qa.contains('QA-01');
      case 'reliability':
        return qa.contains('QA-02');
      case 'security':
        return qa.contains('QA-03');
      default:
        return true;
    }
  }

  @override
  Widget build(BuildContext context) {
    final rawResults = ((_report?['results'] as List?) ?? [])
        .map((e) => Map<String, dynamic>.from(e as Map))
        .toList();
    final passedCount = rawResults.where((r) => r['passed'] == true).length;
    final failedCount = rawResults.length - passedCount;
    final allPassed = !_running && rawResults.isNotEmpty && failedCount == 0;
    final filtered = rawResults.where(_matchesCategory).toList();

    return Scaffold(
      backgroundColor: V2Tokens.bgPlaster,
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 780),
            child: Column(
              children: [
                V2SubScreenAppBar(
                  backLabel: 'Back',
                  trailing: V2ActionPill(
                    icon: Icons.play_arrow_rounded,
                    label: _running ? 'Running…' : 'Re-run',
                    onTap: _running ? null : _runChecks,
                  ),
                ),
                Expanded(
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
                    children: [
                      Row(
                        children: [
                          V2FacetCell(
                            status: _running
                                ? 'review'
                                : allPassed
                                    ? 'approved'
                                    : 'blocked',
                            size: 12,
                            selected: failedCount > 0,
                          ),
                          const SizedBox(width: 8),
                          Text(
                            'Workflow invariants, concurrency & permissions',
                            style: V2Tokens.t3(color: V2Tokens.textSecondary),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text('System Verification', style: V2Tokens.t1()),
                      const SizedBox(height: 12),

                      // Perforated Summary Card
                      Container(
                        decoration: BoxDecoration(
                          color: V2Tokens.surfaceCard,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: V2Tokens.hairline, width: 1),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Padding(
                              padding: const EdgeInsets.fromLTRB(16, 16, 16, 10),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          rawResults.isEmpty
                                              ? '—'
                                              : '$passedCount/${rawResults.length}',
                                          style: V2Tokens.t1(mono: true),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          _running
                                              ? 'Running verification suite…'
                                              : (_report?['isSimulated'] == true
                                                  ? (allPassed
                                                      ? 'Client invariants verified (server offline)'
                                                      : '$failedCount client invariant(s) failed')
                                                  : (allPassed
                                                      ? 'All scenarios verified cleanly'
                                                      : '$failedCount scenario(s) failed')),
                                          style: V2Tokens.t3(color: V2Tokens.textSecondary),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  ElevatedButton(
                                    onPressed: _running ? null : _runChecks,
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: V2Tokens.inkPrussian,
                                      disabledBackgroundColor: V2Tokens.surfaceRecessed,
                                      foregroundColor: V2Tokens.labelOnInk,
                                      elevation: 0,
                                      minimumSize: const Size(0, 44),
                                      padding: const EdgeInsets.symmetric(horizontal: 16),
                                      shape: RoundedRectangleBorder(
                                          borderRadius: BorderRadius.circular(999)),
                                    ),
                                    child: Text(
                                      _running ? 'Running…' : 'Run checks',
                                      style: V2Tokens.t3(
                                        color: V2Tokens.labelOnInk,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const V2TicketPerforation(),
                            Padding(
                              padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  V2SegmentMeter(
                                    okCount: passedCount,
                                    warnCount: _running ? 1 : 0,
                                    errorCount: failedCount,
                                  ),
                                  const SizedBox(height: 8),
                                  Text(
                                    'Data consistency · Outbox resilience · Separation of duties',
                                    style: V2Tokens.t4(color: V2Tokens.textSecondary),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),

                      // Filter Strip
                      V2FilterChipStrip(
                        chips: [
                          (id: 'all', label: 'All ${rawResults.length}'),
                          const (id: 'consistency', label: 'Data Integrity'),
                          const (id: 'reliability', label: 'Reliability'),
                          const (id: 'security', label: 'Access & Audit'),
                        ],
                        selectedId: _categoryFilter,
                        onSelect: (id) => setState(() => _categoryFilter = id),
                      ),
                      const SizedBox(height: 12),

                      // Grouped Inset Verification Scenarios Table
                      Container(
                        clipBehavior: Clip.antiAlias,
                        decoration: BoxDecoration(
                          color: V2Tokens.surfaceCard,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: V2Tokens.hairline, width: 1),
                        ),
                        child: _running && rawResults.isEmpty
                            ? const Padding(
                                padding: EdgeInsets.all(24),
                                child: Center(
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    color: V2Tokens.inkPrussian,
                                  ),
                                ),
                              )
                            : Column(
                                children: List.generate(filtered.length, (idx) {
                                  final item = filtered[idx];
                                  final isLast = idx == filtered.length - 1;
                                  final passed = item['passed'] == true;
                                  final statusKey = passed ? 'approved' : 'blocked';
                                  final scenarioId = (item['id'] ?? '').toString();
                                  final category =
                                      _friendlyCategory((item['qa'] ?? '').toString());

                                  return Container(
                                    decoration: BoxDecoration(
                                      color: !passed
                                          ? V2Tokens.changedRowTint
                                          : Colors.transparent,
                                      border: isLast
                                          ? null
                                          : const Border(
                                              bottom: BorderSide(
                                                color: V2Tokens.hairline,
                                                width: 1,
                                              ),
                                            ),
                                    ),
                                    padding: const EdgeInsets.all(16),
                                    child: Row(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Padding(
                                          padding: const EdgeInsets.only(top: 3),
                                          child: V2FacetCell(
                                            status: statusKey,
                                            size: 13,
                                            selected: !passed,
                                          ),
                                        ),
                                        const SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Row(
                                                mainAxisAlignment:
                                                    MainAxisAlignment.spaceBetween,
                                                children: [
                                                  Flexible(
                                                    child: Text(
                                                      '$scenarioId · $category',
                                                      style: V2Tokens.t4(
                                                          color: V2Tokens.textSecondary),
                                                    ),
                                                  ),
                                                  const SizedBox(width: 8),
                                                  V2StatusBadge(
                                                    status: statusKey,
                                                    customLabel: passed ? 'Passed' : 'Failed',
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 6),
                                              Text(
                                                (item['name'] ?? '').toString(),
                                                style: V2Tokens.t2(),
                                              ),
                                              const SizedBox(height: 4),
                                              Text(
                                                (item['details'] ?? '').toString(),
                                                style: V2Tokens.t3(
                                                    color: V2Tokens.textSecondary),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  );
                                }),
                              ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

