import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import { moveFocus } from '#lib/utils/focus-util.ts';
import { InvocationTracker } from '#lib/utils/invocationTracker.ts';
import { tick } from 'svelte';

const tracker = new InvocationTracker();

const getFocusedThumb = () => {
  const current = document.activeElement as HTMLElement | undefined;
  if (current && current.dataset.thumbnailFocusContainer !== undefined) {
    return current;
  }
};

export const focusNextAsset = () =>
  moveFocus((element) => element.dataset.thumbnailFocusContainer !== undefined, 'next');

export const focusPreviousAsset = () =>
  moveFocus((element) => element.dataset.thumbnailFocusContainer !== undefined, 'previous');

const queryHTMLElement = (query: string) => document.querySelector(query) as HTMLElement;

export const focusAsset = (assetId: string) => {
  const element = queryHTMLElement(`[data-thumbnail-focus-container][data-asset="${assetId}"]`);
  element?.focus({ focusVisible: true });
};

export const setFocusToAsset = (scrollToAsset: (asset: TimelineAsset) => boolean, asset: TimelineAsset) => {
  const scrolled = scrollToAsset(asset);
  if (scrolled) {
    focusAsset(asset.id);
  }
};

export const setFocusTo = async (
  scrollToAsset: (asset: TimelineAsset) => boolean,
  store: TimelineManager,
  direction: 'earlier' | 'later',
  interval: 'day' | 'month' | 'year' | 'asset',
  leadingAssetIds: string[] = [],
) => {
  if (tracker.isActive()) {
    // there are unfinished running invocations, so return early
    return;
  }
  const thumb = getFocusedThumb();
  if (!thumb) {
    return direction === 'earlier' ? focusNextAsset() : focusPreviousAsset();
  }

  const invocation = tracker.startInvocation();
  const id = thumb.dataset.asset;
  if (!thumb || !id) {
    invocation.endInvocation();
    return;
  }

  if (interval === 'asset' && leadingAssetIds.length > 0) {
    const leadingIndex = leadingAssetIds.indexOf(id);
    if (leadingIndex !== -1) {
      const targetLeadingId =
        direction === 'earlier' ? leadingAssetIds[leadingIndex + 1] : leadingAssetIds[leadingIndex - 1];
      if (targetLeadingId) {
        focusAsset(targetLeadingId);
        invocation.endInvocation();
        return;
      }
      if (direction === 'later') {
        invocation.endInvocation();
        return;
      }
      let firstBelow: TimelineAsset | undefined;
      for await (const candidate of store.assetsIterator({ direction: 'earlier' })) {
        firstBelow = candidate;
        break;
      }
      if (!invocation.isStillValid()) {
        return;
      }
      if (firstBelow && scrollToAsset(firstBelow)) {
        await tick();
        if (!invocation.isStillValid()) {
          return;
        }
        focusAsset(firstBelow.id);
      }
      invocation.endInvocation();
      return;
    }
  }

  const asset =
    direction === 'earlier'
      ? await store.getEarlierAsset({ id }, interval)
      : await store.getLaterAsset({ id }, interval);

  if (!invocation.isStillValid()) {
    return;
  }

  if (!asset) {
    if (interval === 'asset' && direction === 'later' && leadingAssetIds.length > 0) {
      store.scrollTo(0);
      await tick();
      if (!invocation.isStillValid()) {
        return;
      }
      focusAsset(leadingAssetIds.at(-1)!);
    }
    invocation.endInvocation();
    return;
  }

  const scrolled = scrollToAsset(asset);
  if (scrolled) {
    await tick();
    if (!invocation.isStillValid()) {
      return;
    }
    focusAsset(asset.id);
  }

  invocation.endInvocation();
};
