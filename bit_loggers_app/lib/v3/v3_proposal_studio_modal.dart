import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../core/app_lifecycle_manager.dart';
import '../core/hardware_tactile_engine.dart';
import '../core/mobile_permission_manager.dart';
import '../models/models.dart';
import '../services/api_service.dart';
import 'v3_components.dart';
import 'v3_tokens.dart';

class V3ProposalStudioModal extends StatefulWidget {
  final ApiService api;
  final V3Palette palette;
  final Campaign? campaign;
  final VoidCallback onClose;
  final Future<void> Function() onSaved;
  final void Function(String title, String description, String status) onNotify;

  const V3ProposalStudioModal({
    super.key,
    required this.api,
    required this.palette,
    this.campaign,
    required this.onClose,
    required this.onSaved,
    required this.onNotify,
  });

  @override
  State<V3ProposalStudioModal> createState() => _V3ProposalStudioModalState();
}

class _V3ProposalStudioModalState extends State<V3ProposalStudioModal> {
  static const _channels = ['Social', 'Search', 'Email', 'Display', 'Video', 'Influencer'];

  late final TextEditingController _titleCtrl;
  late final TextEditingController _budgetCtrl;
  late final TextEditingController _objectiveCtrl;
  late final TextEditingController _audienceCtrl;
  late final TextEditingController _aiPromptCtrl;
  late final TextEditingController _cvrCtrl;
  late final TextEditingController _ctrCtrl;
  late final TextEditingController _roiCtrl;
  late final TextEditingController _cpaCtrl;
  late final TextEditingController _aovCtrl;

  String _channel = 'Social';
  String _aiSummary = '';
  bool _generatingAi = false;
  bool _saving = false;
  bool _capturingMedia = false;
  bool _listeningVoice = false;
  String? _validationError;
  List<Map<String, dynamic>> _attachedCreatives = [];

  bool get _isEditing => widget.campaign != null;
  String get _draftCheckpointKey => 'proposal_${widget.campaign?.campaignId ?? 'new'}';

  @override
  void initState() {
    super.initState();
    final c = widget.campaign;
    final ver = c?.currentVersion;
    final restored = AppLifecycleManager.instance.restoreDraft(_draftCheckpointKey);
    _channel = (restored?['channel'] as String?) ?? ver?.channel ?? 'Social';
    _aiSummary = ver?.aiSummary ?? '';
    final kpi = ver?.kpiProjected;

    _attachedCreatives = (ver?.creatives ?? const [])
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();

    _titleCtrl = TextEditingController(
      text: (restored?['title'] as String?) ?? c?.title ?? '',
    );
    _budgetCtrl = TextEditingController(
      text: (restored?['budget'] as String?) ??
          ((ver?.budget ?? 18000)).round().toString(),
    );
    _objectiveCtrl = TextEditingController(
      text: (restored?['objective'] as String?) ?? ver?.objective ?? '',
    );
    _audienceCtrl = TextEditingController(
      text: (restored?['audience'] as String?) ?? ver?.targetAudience ?? '',
    );
    _aiPromptCtrl = TextEditingController(
      text: (restored?['aiPrompt'] as String?) ?? '',
    );
    _cvrCtrl = TextEditingController(text: (kpi?.conversionRate ?? 4.2).toString());
    _ctrCtrl = TextEditingController(text: (kpi?.ctr ?? 4.8).toString());
    _roiCtrl = TextEditingController(text: (kpi?.roi ?? 4.6).toString());
    _cpaCtrl = TextEditingController(text: (kpi?.cpa ?? 22.0).toString());
    _aovCtrl = TextEditingController(text: (kpi?.aov ?? 135.0).toString());

    MobilePermissionManager.instance.refreshAll();
  }

  void _checkpointDraft() {
    AppLifecycleManager.instance.checkpointDraft(_draftCheckpointKey, {
      'title': _titleCtrl.text,
      'budget': _budgetCtrl.text,
      'channel': _channel,
      'objective': _objectiveCtrl.text,
      'audience': _audienceCtrl.text,
      'aiPrompt': _aiPromptCtrl.text,
    });
  }

  Future<void> _dictateAiPrompt() async {
    if (_listeningVoice) return;
    setState(() => _listeningVoice = true);
    try {
      final spoken = await MobilePermissionManager.instance.captureVoicePrompt(
        context,
        widget.palette,
      );
      if (!mounted || spoken == null || spoken.trim().isEmpty) return;
      setState(() {
        _aiPromptCtrl.text = spoken.trim();
        _validationError = null;
      });
      _checkpointDraft();
      widget.onNotify(
        'Voice input transcribed',
        'Review your spoken goal or tap Draft brief to synthesize targets.',
        'success',
      );
    } finally {
      if (mounted) setState(() => _listeningVoice = false);
    }
  }

  Future<void> _attachMediaCreative({required bool useCamera}) async {
    if (_capturingMedia) return;
    setState(() => _capturingMedia = true);
    try {
      final captured = useCamera
          ? await MobilePermissionManager.instance.captureFromCamera(context, widget.palette)
          : await MobilePermissionManager.instance.pickFromGallery(context, widget.palette);
      if (!mounted || captured == null) return;
      setState(() {
        _attachedCreatives.add({
          'id': 'crt_${DateTime.now().millisecondsSinceEpoch}',
          'source': captured.source,
          'label': captured.label,
          'asset_url': captured.assetPath,
          'width': captured.width,
          'height': captured.height,
        });
      });
      final ramNote = captured.savedMemoryMb > 0
          ? ' · downsampled (saved ${captured.savedMemoryMb.toStringAsFixed(1)} MB RAM)'
          : '';
      widget.onNotify(
        'Creative attached',
        '${captured.label} (${captured.width}×${captured.height}$ramNote)',
        'success',
      );
    } finally {
      if (mounted) setState(() => _capturingMedia = false);
    }
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _budgetCtrl.dispose();
    _objectiveCtrl.dispose();
    _audienceCtrl.dispose();
    _aiPromptCtrl.dispose();
    _cvrCtrl.dispose();
    _ctrCtrl.dispose();
    _roiCtrl.dispose();
    _cpaCtrl.dispose();
    _aovCtrl.dispose();
    super.dispose();
  }

  Future<void> _draftAi() async {
    setState(() => _generatingAi = true);
    try {
      final res = await widget.api.draftWithAI(
        _aiPromptCtrl.text.trim().isNotEmpty
            ? _aiPromptCtrl.text.trim()
            : (_titleCtrl.text.trim().isNotEmpty
                ? _titleCtrl.text.trim()
                : 'Q4 Customer Acquisition Sprint'),
        channel: _channel,
        budget: double.tryParse(_budgetCtrl.text) ?? 18000,
      );
      if (!mounted) return;
      setState(() {
        _validationError = null;
        if (_titleCtrl.text.trim().isEmpty && res['title'] != null) {
          _titleCtrl.text = res['title'].toString();
        }
        if (res['objective'] != null) _objectiveCtrl.text = res['objective'].toString();
        if (res['target_audience'] != null) _audienceCtrl.text = res['target_audience'].toString();
        if (res['channel'] != null) _channel = res['channel'].toString();
        if (res['budget'] != null) _budgetCtrl.text = res['budget'].toString();
        if (res['ai_summary'] != null) _aiSummary = res['ai_summary'].toString();
        if (res['kpi_projected'] is Map) {
          final k = Map<String, dynamic>.from(res['kpi_projected'] as Map);
          if (k['conversionRate'] != null) _cvrCtrl.text = k['conversionRate'].toString();
          if (k['ctr'] != null) _ctrCtrl.text = k['ctr'].toString();
          if (k['roi'] != null) _roiCtrl.text = k['roi'].toString();
          if (k['cpa'] != null) _cpaCtrl.text = k['cpa'].toString();
          if (k['aov'] != null) _aovCtrl.text = k['aov'].toString();
        }
      });
      widget.onNotify(
        'Proposal brief synthesized',
        'Review generated targets and submit when ready.',
        'success',
      );
    } catch (e) {
      widget.onNotify('AI assist failed', e.toString(), 'error');
    } finally {
      if (mounted) setState(() => _generatingAi = false);
    }
  }

  Future<void> _commit({required bool submit}) async {
    if (_titleCtrl.text.trim().isEmpty ||
        _objectiveCtrl.text.trim().isEmpty ||
        _audienceCtrl.text.trim().isEmpty) {
      setState(() {
        _validationError = 'Title, objective, and target audience segment are required.';
      });
      widget.onNotify(
        'Missing required fields',
        'Title, objective, and target audience must all be filled out.',
        'error',
      );
      return;
    }

    setState(() {
      _validationError = null;
      _saving = true;
    });
    try {
      final budgetVal = (double.tryParse(_budgetCtrl.text) ?? 18000).clamp(500.0, 500000.0);
      final payload = {
        'title': _titleCtrl.text.trim(),
        'channel': _channel,
        'budget': budgetVal,
        'objective': _objectiveCtrl.text.trim(),
        'target_audience': _audienceCtrl.text.trim(),
        'kpi_projected': {
          'conversionRate': double.tryParse(_cvrCtrl.text) ?? 4.2,
          'ctr': double.tryParse(_ctrCtrl.text) ?? 4.8,
          'roi': double.tryParse(_roiCtrl.text) ?? 4.6,
          'cpa': double.tryParse(_cpaCtrl.text) ?? 22.0,
          'aov': double.tryParse(_aovCtrl.text) ?? 135.0,
        },
        if (_attachedCreatives.isNotEmpty) 'creatives': _attachedCreatives,
        if (_aiSummary.isNotEmpty) 'ai_summary': _aiSummary,
      };

      final saved = _isEditing
          ? await widget.api.updateCampaign(
              widget.campaign!.campaignId,
              payload,
              expectedVersion: widget.campaign!.currentVersion?.versionNo,
            )
          : await widget.api.createCampaign(payload);

      AppLifecycleManager.instance.clearDraft(_draftCheckpointKey);
      HardwareTactileEngine.instance.successBurst();

      if (submit) {
        await widget.api.submitCampaign(saved.campaignId);
      }

      widget.onNotify(
        submit ? 'Submitted for reviewer signoff' : 'Draft version saved',
        '${saved.title} · version v${saved.currentVersion?.versionNo ?? 1}',
        'success',
      );
      await widget.onSaved();
      widget.onClose();
    } catch (e) {
      widget.onNotify('Could not save brief', e.toString(), 'error');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.palette;
    final verTag = _isEditing
        ? 'Creates v${(widget.campaign!.currentVersion?.versionNo ?? 1) + 1}'
        : 'Creates v1';

    return Center(
      child: Material(
        color: Colors.transparent,
        child: Container(
          width: math.min(660.0, MediaQuery.of(context).size.width - 24),
          margin: const EdgeInsets.all(12),
          constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.9),
          decoration: BoxDecoration(
            color: p.bgPrimary,
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: p.borderDefault),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withOpacity(0.22),
                blurRadius: 42,
                offset: const Offset(0, 12),
              ),
            ],
          ),
          child: Column(
            children: [
              // Header
              Container(
                padding: const EdgeInsets.fromLTRB(20, 16, 14, 14),
                decoration: BoxDecoration(
                  border: Border(bottom: BorderSide(color: p.separator)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Wrap(
                        spacing: 10,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            _isEditing
                                ? 'Revise ${widget.campaign!.title}'
                                : 'New campaign proposal',
                            style: V3Tokens.title2(p),
                          ),
                          V3Badge(label: verTag, palette: p),
                        ],
                      ),
                    ),
                    IconButton(
                      onPressed: widget.onClose,
                      icon: Icon(Icons.close_rounded, color: p.iconSecondary),
                    ),
                  ],
                ),
              ),

              // Body
              Expanded(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      // AI Brief Assistant
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: p.bgSecondary,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: p.borderDefault),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Icon(Icons.auto_awesome_outlined, size: 16, color: p.accentText),
                                const SizedBox(width: 6),
                                Text('AI brief assistant', style: V3Tokens.bodyMedium(p)),
                              ],
                            ),
                            const SizedBox(height: 10),
                            LayoutBuilder(
                              builder: (context, constraints) {
                                final isNarrow = constraints.maxWidth < 460;
                                final promptField = TextField(
                                  controller: _aiPromptCtrl,
                                  onChanged: (_) => _checkpointDraft(),
                                  style: V3Tokens.bodyMedium(p),
                                  decoration: InputDecoration(
                                    isDense: true,
                                    filled: true,
                                    fillColor: p.bgPrimary,
                                    hintText: 'Describe launch goal, offer, or audience segment…',
                                    hintStyle: V3Tokens.bodyRegular(p, color: p.textTertiary),
                                    border: OutlineInputBorder(
                                      borderRadius: BorderRadius.circular(10),
                                      borderSide: BorderSide(color: p.borderDefault),
                                    ),
                                    enabledBorder: OutlineInputBorder(
                                      borderRadius: BorderRadius.circular(10),
                                      borderSide: BorderSide(color: p.borderDefault),
                                    ),
                                  ),
                                );
                                final voiceBtn = Semantics(
                                  button: true,
                                  label: 'Dictate brief with voice',
                                  child: InkWell(
                                    onTap: (_listeningVoice || _generatingAi) ? null : _dictateAiPrompt,
                                    borderRadius: BorderRadius.circular(10),
                                    child: ConstrainedBox(
                                      constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 10),
                                        decoration: BoxDecoration(
                                          color: _listeningVoice ? p.accentBgSoft : p.bgPrimary,
                                          borderRadius: BorderRadius.circular(10),
                                          border: Border.all(
                                            color: _listeningVoice ? p.accent500 : p.borderDefault,
                                          ),
                                        ),
                                        child: Icon(
                                          _listeningVoice ? Icons.graphic_eq_rounded : Icons.mic_none_rounded,
                                          size: 18,
                                          color: _listeningVoice ? p.accentText : p.iconSecondary,
                                        ),
                                      ),
                                    ),
                                  ),
                                );
                                final draftBtn = V3Button(
                                  label: _generatingAi ? 'Generating…' : 'Draft brief',
                                  icon: Icons.auto_awesome_outlined,
                                  palette: p,
                                  onTap: _generatingAi ? null : _draftAi,
                                );
                                if (isNarrow) {
                                  return Column(
                                    crossAxisAlignment: CrossAxisAlignment.stretch,
                                    children: [
                                      promptField,
                                      const SizedBox(height: 8),
                                      Row(
                                        mainAxisAlignment: MainAxisAlignment.end,
                                        children: [
                                          voiceBtn,
                                          const SizedBox(width: 8),
                                          draftBtn,
                                        ],
                                      ),
                                    ],
                                  );
                                }
                                return Row(
                                  children: [
                                    Expanded(child: promptField),
                                    const SizedBox(width: 8),
                                    voiceBtn,
                                    const SizedBox(width: 8),
                                    draftBtn,
                                  ],
                                );
                              },
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),

                      _labeledField(p, 'Campaign title *', _titleCtrl, 'e.g. Q4 Enterprise Launch'),
                      const SizedBox(height: 12),

                      LayoutBuilder(
                        builder: (context, constraints) {
                          final isNarrow = constraints.maxWidth < 460;
                          final channelCol = Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Primary channel', style: V3Tokens.caption(p)),
                              const SizedBox(height: 6),
                              PopupMenuButton<String>(
                                color: p.bgPrimary,
                                onSelected: (ch) => setState(() => _channel = ch),
                                itemBuilder: (_) => _channels
                                    .map((ch) => PopupMenuItem(
                                        value: ch, child: Text(ch, style: V3Tokens.bodyMedium(p))))
                                    .toList(),
                                child: Container(
                                  height: 40,
                                  padding: const EdgeInsets.symmetric(horizontal: 12),
                                  decoration: BoxDecoration(
                                    color: p.bgPrimary,
                                    borderRadius: BorderRadius.circular(10),
                                    border: Border.all(color: p.borderDefault),
                                  ),
                                  child: Row(
                                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(_channel, style: V3Tokens.bodyMedium(p)),
                                      Icon(Icons.keyboard_arrow_down_rounded,
                                          color: p.iconSecondary),
                                    ],
                                  ),
                                ),
                              ),
                            ],
                          );
                          final budgetField = _labeledField(
                            p,
                            'Total budget (USD) *',
                            _budgetCtrl,
                            '18000',
                            keyboardType: TextInputType.number,
                          );
                          if (isNarrow) {
                            return Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                channelCol,
                                const SizedBox(height: 12),
                                budgetField,
                              ],
                            );
                          }
                          return Row(
                            children: [
                              Expanded(child: channelCol),
                              const SizedBox(width: 12),
                              Expanded(child: budgetField),
                            ],
                          );
                        },
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text('Presets:', style: V3Tokens.caption(p)),
                          for (final preset in const [15000, 20000, 25000, 30000, 35000])
                            InkWell(
                              onTap: () => setState(() => _budgetCtrl.text = '$preset'),
                              borderRadius: BorderRadius.circular(999),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                                decoration: BoxDecoration(
                                  color: _budgetCtrl.text.trim() == '$preset'
                                      ? p.accentBgSoft
                                      : p.bgSecondary,
                                  borderRadius: BorderRadius.circular(999),
                                  border: Border.all(
                                    color: _budgetCtrl.text.trim() == '$preset'
                                        ? p.accent500
                                        : p.borderDefault,
                                  ),
                                ),
                                child: Text(
                                  '\$${preset ~/ 1000}k',
                                  style: V3Tokens.caption(
                                    p,
                                    color: _budgetCtrl.text.trim() == '$preset'
                                        ? p.accentText
                                        : p.textSecondary,
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      _labeledField(
                        p,
                        'Campaign objective *',
                        _objectiveCtrl,
                        'State measurable conversion goals, offer positioning, and guardrails…',
                        maxLines: 3,
                      ),
                      const SizedBox(height: 12),
                      _labeledField(
                        p,
                        'Target audience segment *',
                        _audienceCtrl,
                        'Specify buyer cohort, exclusions, and regional constraints…',
                        maxLines: 2,
                      ),
                      const SizedBox(height: 14),

                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: p.bgSecondary,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: p.borderDefault),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Projected KPI targets', style: V3Tokens.bodyMedium(p)),
                            const SizedBox(height: 10),
                            LayoutBuilder(
                              builder: (context, constraints) {
                                final cols = constraints.maxWidth >= 500
                                    ? 5
                                    : (constraints.maxWidth >= 320 ? 3 : 2);
                                const gap = 10.0;
                                final itemW = (constraints.maxWidth - gap * (cols - 1)) / cols;
                                return Wrap(
                                  spacing: gap,
                                  runSpacing: gap,
                                  children: [
                                    _smallKpiField(p, 'CVR (%)', _cvrCtrl, width: itemW),
                                    _smallKpiField(p, 'CTR (%)', _ctrCtrl, width: itemW),
                                    _smallKpiField(p, 'ROI (x)', _roiCtrl, width: itemW),
                                    _smallKpiField(p, 'CPA (\$)', _cpaCtrl, width: itemW),
                                    _smallKpiField(p, 'AOV (\$)', _aovCtrl, width: itemW),
                                  ],
                                );
                              },
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 14),
                      _buildCreativesCard(p),
                      if (_validationError != null) ...[
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                          decoration: BoxDecoration(
                            color: p.chipColors('rose').bg,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            _validationError!,
                            style: V3Tokens.caption(p, color: p.chipColors('rose').fg),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),

              // Footer
              Container(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                decoration: BoxDecoration(
                  border: Border(top: BorderSide(color: p.separator)),
                ),
                child: Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  alignment: WrapAlignment.end,
                  children: [
                    V3Button(
                      label: 'Cancel',
                      variant: V3ButtonVariant.ghost,
                      palette: p,
                      onTap: (_saving || _generatingAi) ? null : widget.onClose,
                    ),
                    V3Button(
                      label: 'Save draft',
                      icon: Icons.save_outlined,
                      palette: p,
                      onTap: (_saving || _generatingAi) ? null : () => _commit(submit: false),
                    ),
                    V3Button(
                      label: _saving
                          ? 'Submitting…'
                          : _generatingAi
                              ? 'Drafting with AI…'
                              : 'Save & submit for review',
                      icon: Icons.send_outlined,
                      variant: V3ButtonVariant.primary,
                      palette: p,
                      onTap: (_saving || _generatingAi) ? null : () => _commit(submit: true),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _labeledField(
    V3Palette p,
    String label,
    TextEditingController ctrl,
    String hint, {
    int maxLines = 1,
    TextInputType? keyboardType,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: V3Tokens.caption(p)),
        const SizedBox(height: 6),
        TextField(
          controller: ctrl,
          maxLines: maxLines,
          keyboardType: keyboardType,
          onChanged: (_) {
            if (_validationError != null) setState(() => _validationError = null);
            _checkpointDraft();
          },
          style: V3Tokens.bodyMedium(p),
          decoration: InputDecoration(
            isDense: true,
            filled: true,
            fillColor: p.bgPrimary,
            hintText: hint,
            hintStyle: V3Tokens.bodyRegular(p, color: p.textTertiary),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.borderDefault),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(10),
              borderSide: BorderSide(color: p.borderDefault),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildCreativesCard(V3Palette p) {
    return AnimatedBuilder(
      animation: MobilePermissionManager.instance,
      builder: (context, _) {
        final pm = MobilePermissionManager.instance;
        final camState = pm.statusOf(MobileCapability.camera);
        final galState = pm.statusOf(MobileCapability.photos);
        final micState = pm.statusOf(MobileCapability.microphone);

        return Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: p.bgSecondary,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: p.borderDefault),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.collections_outlined, size: 16, color: p.accentText),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text('Creative assets & voice capture', style: V3Tokens.bodyMedium(p)),
                  ),
                  Text(
                    '${_attachedCreatives.length} attached',
                    style: V3Tokens.caption(p, color: p.textTertiary),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  _permChip(p, 'Camera', camState),
                  _permChip(p, 'Gallery', galState),
                  _permChip(p, 'Voice', micState),
                ],
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  _mediaActionButton(
                    p: p,
                    icon: Icons.photo_camera_outlined,
                    label: _capturingMedia ? 'Capturing…' : 'Take photo',
                    badgeText: camState.label,
                    badgeOk: camState.canProceed,
                    onTap: _capturingMedia ? null : () => _attachMediaCreative(useCamera: true),
                  ),
                  _mediaActionButton(
                    p: p,
                    icon: Icons.photo_library_outlined,
                    label: 'Choose from gallery',
                    badgeText: galState.label,
                    badgeOk: galState.canProceed,
                    onTap: _capturingMedia ? null : () => _attachMediaCreative(useCamera: false),
                  ),
                ],
              ),
              if (_attachedCreatives.isNotEmpty) ...[
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (int i = 0; i < _attachedCreatives.length; i++)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                        decoration: BoxDecoration(
                          color: p.bgPrimary,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: p.borderDefault),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Icon(
                              _attachedCreatives[i]['source'] == 'camera'
                                  ? Icons.photo_camera_outlined
                                  : Icons.image_outlined,
                              size: 14,
                              color: p.accentText,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              '${_attachedCreatives[i]['label'] ?? 'Creative'}'
                              '${_attachedCreatives[i]['width'] != null ? ' · ${_attachedCreatives[i]['width']}×${_attachedCreatives[i]['height']}' : ''}',
                              style: V3Tokens.caption(p, color: p.textPrimary),
                            ),
                            const SizedBox(width: 6),
                            GestureDetector(
                              onTap: () => setState(() => _attachedCreatives.removeAt(i)),
                              child: Icon(Icons.close_rounded, size: 14, color: p.iconTertiary),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
              ],
            ],
          ),
        );
      },
    );
  }

  Widget _mediaActionButton({
    required V3Palette p,
    required IconData icon,
    required String label,
    required String badgeText,
    required bool badgeOk,
    required VoidCallback? onTap,
  }) {
    final tone = badgeOk ? p.chipColors('lime') : p.chipColors('neutral');
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 44),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: p.bgPrimary,
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: p.borderDefault),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 16, color: p.textPrimary),
              const SizedBox(width: 7),
              Text(label, style: V3Tokens.bodyMedium(p)),
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: tone.bg,
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  badgeText,
                  style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: tone.fg),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _smallKpiField(V3Palette p, String label, TextEditingController ctrl, {double width = 106}) {
    return SizedBox(
      width: width,
      child: _labeledField(p, label, ctrl, '0', keyboardType: TextInputType.number),
    );
  }

  Widget _permChip(V3Palette p, String title, PermissionGrantState state) {
    final tone = state == PermissionGrantState.granted
        ? 'lime'
        : state == PermissionGrantState.limited
            ? 'cyan'
            : state == PermissionGrantState.permanentlyDenied
                ? 'rose'
                : 'neutral';
    final c = p.chipColors(tone);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: c.bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        '$title: ${state.label}',
        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: c.fg),
      ),
    );
  }
}
