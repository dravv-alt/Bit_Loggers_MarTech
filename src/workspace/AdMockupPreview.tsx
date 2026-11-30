import {
  RiExternalLinkLine,
  RiHeart3Line,
  RiMailOpenLine,
  RiMegaphoneLine,
  RiPlayCircleLine,
  RiSearchLine,
  RiShareForwardLine,
  RiVerifiedBadgeFill,
} from '@remixicon/react';
import { Avatar } from '@/components/base/avatar/avatar';
import { Badge } from '@/components/base/badges/badge';
import { Chip } from '@/components/base/badges/chip';
import { channelChipColor, formatMoney } from './workspaceApi';

export interface AdMockupPreviewProps {
  title: string;
  channel: string;
  budget: number;
  objective: string;
  targetAudience: string;
  headline?: string;
  cta?: string;
  ctr?: number;
  conversionRate?: number;
  compact?: boolean;
}

export function AdMockupPreview({
  title,
  channel,
  budget,
  objective,
  targetAudience,
  headline,
  cta = 'Book demo',
  ctr = 4.8,
  conversionRate = 4.2,
  compact = false,
}: AdMockupPreviewProps) {
  const safeTitle = title.trim() || 'Untitled Campaign Launch';
  const displayHeadline = headline?.trim() || safeTitle;
  const bodyCopy =
    objective.trim() ||
    'Accelerate qualified enterprise demand with targeted high-intent messaging and guarded acquisition cost.';
  const audience =
    targetAudience.trim() || 'High-intent B2B buyers and decision-makers in core tier-1 markets.';

  const chLower = channel.toLowerCase();

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border-button-default bg-background-secondary-default p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Chip variant="caption" color={channelChipColor(channel)}>
            {channel} format
          </Chip>
          <span className="text-caption-1-medium text-text-secondary">
            Live creative placement preview
          </span>
        </div>
        <div className="flex items-center gap-2 text-caption-1-medium text-text-tertiary tabular-nums">
          <span>Est. CTR {ctr.toFixed(1)}%</span>
          <span>·</span>
          <span>Est. CVR {conversionRate.toFixed(1)}%</span>
        </div>
      </div>

      {/* Channel-specific creative frame */}
      {chLower === 'search' ? (
        <div className="rounded-xl border border-border-button-default bg-background-primary-default p-4 shadow-card">
          <div className="flex items-center gap-2 text-caption-1-medium text-text-tertiary">
            <RiSearchLine className="size-3.5" aria-hidden />
            <span>Sponsored · campaigngrid.example/enterprise</span>
          </div>
          <h4 className="mt-1.5 text-title-3-medium text-accent-600">{displayHeadline}</h4>
          <p className="mt-1 line-clamp-2 text-body-2-regular text-text-secondary">{bodyCopy}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge color="neutral">CPA Guarded</Badge>
            <span className="text-caption-1-regular text-text-tertiary">
              {cta} · Target: {audience.slice(0, 48)}
            </span>
          </div>
        </div>
      ) : chLower === 'email' ? (
        <div className="overflow-hidden rounded-xl border border-border-button-default bg-background-primary-default shadow-card">
          <div className="flex items-center justify-between border-b border-separator-border bg-background-secondary-default px-3.5 py-2">
            <div className="flex items-center gap-2">
              <RiMailOpenLine className="size-4 text-status-orange-text" aria-hidden />
              <span className="text-caption-1-semibold text-text-primary">
                Subject: {displayHeadline}
              </span>
            </div>
            <Badge color="neutral">Inbox preview</Badge>
          </div>
          <div className="p-4">
            <p className="text-body-2-regular text-text-secondary">{bodyCopy}</p>
            <div className="mt-3 flex items-center justify-between gap-2 border-t border-separator-border pt-3">
              <span className="text-caption-1-regular text-text-tertiary">
                Segment: {audience.slice(0, 46)}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-600 px-3 py-1 text-caption-1-semibold text-white">
                {cta} <RiExternalLinkLine className="size-3" aria-hidden />
              </span>
            </div>
          </div>
        </div>
      ) : chLower === 'video' ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border-button-default bg-background-primary-default p-4 shadow-card sm:flex-row sm:items-center">
          <div className="relative flex h-28 w-full shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-status-lime-bg to-status-cyan-bg sm:w-44">
            <div className="flex size-11 items-center justify-center rounded-full bg-background-primary-default/90 shadow-card">
              <RiPlayCircleLine className="size-6 text-text-primary" aria-hidden />
            </div>
            <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white tabular-nums">
              0:15 HD
            </span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <RiMegaphoneLine className="size-3.5 text-text-tertiary" aria-hidden />
              <span className="text-caption-1-medium text-text-tertiary">Skippable stream placement</span>
            </div>
            <h4 className="mt-1 truncate text-headline-medium text-text-primary">{displayHeadline}</h4>
            <p className="mt-1 line-clamp-2 text-body-2-regular text-text-secondary">{bodyCopy}</p>
            <div className="mt-2.5 flex items-center gap-2">
              <Badge color="primary">{cta}</Badge>
              <span className="truncate text-caption-1-regular text-text-tertiary tabular-nums">
                Cap {formatMoney(budget)}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-border-button-default bg-background-primary-default p-4 shadow-card">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Avatar size="sm" color="blue" initials={channel.slice(0, 1).toUpperCase()} />
              <div className="flex flex-col">
                <div className="flex items-center gap-1">
                  <span className="text-body-2-semibold text-text-primary">CampaignGrid Partner</span>
                  <RiVerifiedBadgeFill className="size-3.5 text-accent-600" aria-hidden />
                </div>
                <span className="text-caption-1-regular text-text-tertiary">
                  Sponsored · {channel} placement
                </span>
              </div>
            </div>
            <Badge color="neutral" className="tabular-nums">
              {formatMoney(budget)}
            </Badge>
          </div>
          <h4 className="mt-3 text-body-medium text-text-primary">{displayHeadline}</h4>
          <p className="mt-1 line-clamp-2 text-body-2-regular text-text-secondary">{bodyCopy}</p>
          {!compact && (
            <div className="mt-3 flex items-center justify-between rounded-xl bg-background-secondary-default px-3 py-2.5">
              <span className="truncate text-caption-1-regular text-text-secondary">
                Audience: {audience}
              </span>
              <span className="ml-2 shrink-0 rounded-full bg-accent-600 px-3 py-1 text-caption-1-semibold text-white">
                {cta}
              </span>
            </div>
          )}
          <div className="mt-3 flex items-center gap-4 border-t border-separator-border pt-2.5 text-caption-1-medium text-text-tertiary">
            <span className="inline-flex items-center gap-1">
              <RiHeart3Line className="size-3.5" aria-hidden /> Engage
            </span>
            <span className="inline-flex items-center gap-1">
              <RiShareForwardLine className="size-3.5" aria-hidden /> Share
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

