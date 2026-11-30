import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/in_app_notification_service.dart';
import '../v3/v3_tokens.dart';

/// Apple HIG-compliant In-App Notification Banner Overlay.
/// Mounts as a top-level overlay in mobile & desktop shells with:
/// - Fluid spring entry physics (Curves.easeOutBack)
/// - Swipe-up gesture dismissal with tactile haptics
/// - Frosted glass translucent material (ImageFilter.blur)
/// - Visual micro-progress indicator showing remaining display time
/// - Direct deep-link tap support
class AnimatedNotificationBannerOverlay extends StatelessWidget {
  final V3Palette palette;
  final void Function(String campaignId)? onInspectCampaign;

  const AnimatedNotificationBannerOverlay({
    super.key,
    required this.palette,
    this.onInspectCampaign,
  });

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: InAppNotificationController.instance,
      builder: (context, _) {
        final notifications = InAppNotificationController.instance.activeNotifications;
        if (notifications.isEmpty) return const SizedBox.shrink();

        final width = MediaQuery.of(context).size.width;
        final isMobile = width < 640;

        return Positioned(
          top: 12,
          left: isMobile ? 12 : null,
          right: isMobile ? 12 : 20,
          child: ConstrainedBox(
            constraints: BoxConstraints(
              maxWidth: isMobile ? double.infinity : 420,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: isMobile ? CrossAxisAlignment.stretch : CrossAxisAlignment.end,
              children: notifications.map((item) {
                return Padding(
                  key: ValueKey(item.id),
                  padding: const EdgeInsets.only(bottom: 8),
                  child: _BannerCard(
                    item: item,
                    palette: palette,
                    onInspectCampaign: onInspectCampaign,
                  ),
                );
              }).toList(),
            ),
          ),
        );
      },
    );
  }
}

class _BannerCard extends StatefulWidget {
  final InAppNotificationItem item;
  final V3Palette palette;
  final void Function(String campaignId)? onInspectCampaign;

  const _BannerCard({
    required this.item,
    required this.palette,
    this.onInspectCampaign,
  });

  @override
  State<_BannerCard> createState() => _BannerCardState();
}

class _BannerCardState extends State<_BannerCard> with TickerProviderStateMixin {
  late final AnimationController _animController;
  late final Animation<Offset> _slideAnimation;
  late final Animation<double> _fadeAnimation;
  late final Animation<double> _scaleAnimation;
  late final AnimationController _progressController;

  double _dragOffsetY = 0.0;

  @override
  void initState() {
    super.initState();
    _animController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 360),
    );

    _slideAnimation = Tween<Offset>(
      begin: const Offset(0, -1.1),
      end: Offset.zero,
    ).animate(CurvedAnimation(
      parent: _animController,
      curve: Curves.easeOutBack,
      reverseCurve: Curves.easeInCubic,
    ));

    _fadeAnimation = Tween<double>(
      begin: 0.0,
      end: 1.0,
    ).animate(CurvedAnimation(
      parent: _animController,
      curve: Curves.easeOut,
    ));

    _scaleAnimation = Tween<double>(
      begin: 0.94,
      end: 1.0,
    ).animate(CurvedAnimation(
      parent: _animController,
      curve: Curves.easeOutBack,
    ));

    _progressController = AnimationController(
      vsync: this,
      duration: widget.item.duration,
    );

    _animController.forward();
    _progressController.forward();
  }

  @override
  void dispose() {
    _animController.dispose();
    _progressController.dispose();
    super.dispose();
  }

  void _dismissWithAnim() async {
    HapticFeedback.selectionClick();
    if (mounted) {
      await _animController.reverse();
    }
    InAppNotificationController.instance.dismiss(widget.item.id);
  }

  IconData _getIcon(NotificationSeverity severity) {
    switch (severity) {
      case NotificationSeverity.success:
        return Icons.check_circle_rounded;
      case NotificationSeverity.error:
        return Icons.error_rounded;
      case NotificationSeverity.warning:
        return Icons.warning_amber_rounded;
      case NotificationSeverity.info:
        return Icons.info_outline_rounded;
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.palette;
    final item = widget.item;
    final c = p.chipColors(item.tone);

    return SlideTransition(
      position: _slideAnimation,
      child: FadeTransition(
        opacity: _fadeAnimation,
        child: ScaleTransition(
          scale: _scaleAnimation,
          child: GestureDetector(
            onVerticalDragUpdate: (details) {
              if (details.primaryDelta != null && details.primaryDelta! < 0) {
                setState(() {
                  _dragOffsetY += details.primaryDelta!;
                });
              }
            },
            onVerticalDragEnd: (details) {
              // If swiped up with velocity or dragged more than 24pt, dismiss
              if (_dragOffsetY < -24 || (details.primaryVelocity != null && details.primaryVelocity! < -300)) {
                _dismissWithAnim();
              } else {
                setState(() => _dragOffsetY = 0.0);
              }
            },
            onTap: () {
              if (item.onTap != null) {
                item.onTap!();
              } else if (item.campaignId != null && widget.onInspectCampaign != null) {
                widget.onInspectCampaign!(item.campaignId!);
                _dismissWithAnim();
              }
            },
            child: Transform.translate(
              offset: Offset(0, _dragOffsetY),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: BackdropFilter(
                  filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
                  child: Container(
                    decoration: BoxDecoration(
                      color: p.bgPrimary.withOpacity(p.isDark ? 0.88 : 0.94),
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: p.borderDefault.withOpacity(0.9),
                        width: 0.8,
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: Colors.black.withOpacity(p.isDark ? 0.35 : 0.08),
                          blurRadius: 18,
                          offset: const Offset(0, 6),
                        ),
                        BoxShadow(
                          color: Colors.black.withOpacity(0.04),
                          blurRadius: 4,
                          offset: const Offset(0, 1),
                        ),
                      ],
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              // Severity Icon Pill
                              Container(
                                width: 28,
                                height: 28,
                                decoration: BoxDecoration(
                                  color: c.bg,
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Icon(
                                  _getIcon(item.severity),
                                  size: 16,
                                  color: c.fg,
                                ),
                              ),
                              const SizedBox(width: 12),
                              // Content Block
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      item.title,
                                      style: TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                        color: p.textPrimary,
                                        letterSpacing: -0.2,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      item.message,
                                      style: TextStyle(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w400,
                                        color: p.textSecondary,
                                        height: 1.3,
                                      ),
                                    ),
                                    if (item.campaignId != null) ...[
                                      const SizedBox(height: 6),
                                      Row(
                                        children: [
                                          Text(
                                            'Tap to inspect campaign',
                                            style: TextStyle(
                                              fontSize: 11,
                                              fontWeight: FontWeight.w500,
                                              color: p.accentText,
                                            ),
                                          ),
                                          const SizedBox(width: 4),
                                          Icon(
                                            Icons.arrow_forward_ios_rounded,
                                            size: 9,
                                            color: p.accentText,
                                          ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                              // Dismiss Icon
                              GestureDetector(
                                onTap: _dismissWithAnim,
                                behavior: HitTestBehavior.opaque,
                                child: Padding(
                                  padding: const EdgeInsets.only(left: 8, top: 2),
                                  child: Icon(
                                    Icons.close_rounded,
                                    size: 16,
                                    color: p.iconTertiary,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        // Micro Remaining Time Progress Bar
                        AnimatedBuilder(
                          animation: _progressController,
                          builder: (context, _) {
                            final remaining = 1.0 - _progressController.value;
                            return Container(
                              height: 2,
                              width: double.infinity,
                              color: p.borderDefault.withOpacity(0.3),
                              alignment: Alignment.centerLeft,
                              child: FractionallySizedBox(
                                widthFactor: remaining.clamp(0.0, 1.0),
                                child: Container(
                                  decoration: BoxDecoration(
                                    color: c.fg.withOpacity(0.7),
                                    borderRadius: BorderRadius.circular(1),
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
