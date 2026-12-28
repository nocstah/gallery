<script lang="ts">
  import ActionMenuItem from '#lib/components/ActionMenuItem.svelte';
  import UserPageLayout, { headerId } from '#lib/components/layouts/UserPageLayout.svelte';
  import ExplorerList from '#lib/components/omarchy/ExplorerList.svelte';
  import ButtonContextMenu from '#lib/components/shared-components/context-menu/ButtonContextMenu.svelte';
  import Sidebar from '#lib/components/sidebar/Sidebar.svelte';
  import ExplorerTree from '#lib/components/sidebar/explorer-tree.svelte';
  import AssetSelectControlBar from '#lib/components/timeline/AssetSelectControlBar.svelte';
  import Timeline from '#lib/components/timeline/Timeline.svelte';
  import TimelineRouteGroupingBar from '#lib/components/timeline/TimelineRouteGroupingBar.svelte';
  import DeleteAssetsAction from '#lib/components/timeline/actions/DeleteAssetsAction.svelte';
  import DownloadAction from '#lib/components/timeline/actions/DownloadAction.svelte';
  import RotateAction from '#lib/components/timeline/actions/RotateAction.svelte';
  import SelectAllAction from '#lib/components/timeline/actions/SelectAllAction.svelte';
  import SetVisibilityAction from '#lib/components/timeline/actions/SetVisibilityAction.svelte';
  import SkipLink from '#lib/elements/SkipLink.svelte';
  import { timelineGroupingProps } from '#lib/gallery/filtered-timeline/timeline-grouping.svelte.ts';
  import TimelinePhotoMenu from '#lib/gallery/photo-menu/TimelinePhotoMenu.svelte';
  import { keepRouteData } from '#lib/gallery/utils/keep-route-data.svelte.ts';
  import { assetMultiSelectManager } from '#lib/managers/asset-multi-select-manager.svelte.ts';
  import { registerSelectionContext } from '#lib/managers/command-context-manager.svelte.ts';
  import { TimelineManager } from '#lib/managers/timeline-manager/timeline-manager.svelte.ts';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { getAllTagsQuery } from '#lib/queries/tag.query.ts';
  import { Route } from '#lib/route.ts';
  import { getAssetBulkActions } from '#lib/services/asset.service.ts';
  import { getTagActions } from '#lib/services/tag.service.ts';
  import { TreeNode } from '#lib/utils/tree-utils.ts';
  import { ActionButton, CommandPaletteDefaultProvider, IconButton } from '@immich/ui';
  import { mdiArrowLeft, mdiDotsVertical, mdiTagMultipleOutline, mdiTagOutline } from '@mdi/js';
  import { t } from 'svelte-i18n';
  import type { PageData } from './$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();
  const routeData = keepRouteData(
    () => data,
    (next) => typeof next.path === 'string',
  );

  const query = createPreloadedQuery(getAllTagsQuery);
  const keptTags = keepRouteData(() => query.data, Array.isArray);
  const tags = $derived(keptTags.current);
  const tree = $derived(TreeNode.fromTags(tags));
  const tag = $derived(tree.traverse(routeData.current.path));

  let timelineManager = $state<TimelineManager>() as TimelineManager;
  const timelineGrouping = timelineGroupingProps(() => timelineManager, { hideWhenEmpty: false });
  // Tags can belong to a space's owner while the tagged assets are only reachable through the
  // shared space, so opt into shared-space assets (#647). Visibility stays unset, as upstream's:
  // your own archived photos stay under their tags; other members' never come in (#1530).
  const options = $derived({
    deferInit: !tag,
    tagId: tag?.id,
    withSharedSpaces: true,
    grouping: timelineGrouping.grouping,
  });

  const getLink = (path: string) => Route.tags({ path });

  // Local Omarchy layer: the tag on screen titles the one bar, as an album does, with an arrow up a level and its
  // full path in data type when it sits inside another; the top level says how many tags there are
  const barTitle = $derived(tag.path ? tag.value : (routeData.current.meta?.title ?? ''));
  const barDescription = $derived(
    tag.path
      ? tag.parents.length > 0
        ? tag.path
        : undefined
      : $t('cmdk_count_tags', { values: { count: tags.length } }),
  );
  const tagsIn = (node: TreeNode) =>
    node.size > 0 ? $t('cmdk_count_tags', { values: { count: node.size } }) : undefined;

  const handleSetVisibility = (assetIds: string[]) => {
    timelineManager.removeAssets(assetIds);
    assetMultiSelectManager.clear();
  };

  registerSelectionContext({
    getAssets: () => assetMultiSelectManager.assets,
    clearSelection: () => assetMultiSelectManager.clear(),
    canAddToAlbum: () => true,
    getOnFavorite: () =>
      timelineManager
        ? (ids, isFavorite) => timelineManager.update(ids, (asset) => (asset.isFavorite = isFavorite))
        : undefined,
    getOnArchive: () =>
      timelineManager
        ? (ids, visibility) => timelineManager.update(ids, (asset) => (asset.visibility = visibility))
        : undefined,
    getOnDelete: () => (timelineManager ? (assetIds) => timelineManager.removeAssets(assetIds) : undefined),
    getOnUndoDelete: () => (timelineManager ? (assets) => timelineManager.upsertAssets(assets) : undefined),
  });

  const { Create, Update, Delete } = $derived(getTagActions($t, tag));
</script>

<UserPageLayout title={barTitle} description={barDescription} actions={[Create, Update, Delete]}>
  {#snippet leading()}
    {#if tag.parent}
      <IconButton
        shape="round"
        color="secondary"
        variant="ghost"
        icon={mdiArrowLeft}
        aria-label={$t('to_parent')}
        href={getLink(tag.parent.path)}
      />
    {/if}
  {/snippet}
  {#snippet sidebar()}
    <Sidebar>
      <SkipLink target={`#${headerId}`} text={$t('skip_to_tags')} breakpoint="md" />
      <!-- Local Omarchy layer: the tree reads like the albums' tree (sidebar/explorer-tree.svelte) -->
      <ExplorerTree
        {tree}
        active={tag.path}
        {getLink}
        title={$t('tags')}
        icon={{ icon: mdiTagMultipleOutline, flipped: true }}
        nodeIcon={{ closed: mdiTagOutline, open: mdiTagOutline }}
        scope="tags"
      />
    </Sidebar>
  {/snippet}

  <!-- Local Omarchy layer: the level's tags as a calm list on the gutter (omarchy/ExplorerList.svelte), where upstream
       drew a breadcrumb slab and a grid of 64px icons; the bar carries the way up -->
  <section class="h-full immich-scrollbar overflow-auto">
    {#if tag.hasAssets}
      <TimelineRouteGroupingBar class="ps-0" {...timelineGrouping.barProps} />
      <Timeline
        enableRouting={true}
        bind:timelineManager
        {options}
        assetInteraction={assetMultiSelectManager}
        {...timelineGrouping.timelineProps}
      >
        {#snippet empty()}
          <ExplorerList node={tag} {getLink} icon={mdiTagOutline} count={tagsIn} label={$t('tags')} />
        {/snippet}
      </Timeline>
    {:else}
      <ExplorerList node={tag} {getLink} icon={mdiTagOutline} count={tagsIn} label={$t('tags')} />
    {/if}
  </section>
</UserPageLayout>

<!-- Local Omarchy layer: right-click menu on the tag's photos, acting on the selection like the bar below
     (gallery/photo-menu) -->
<TimelinePhotoMenu
  page="tags"
  {timelineManager}
  reveal
  onFavorite={(ids, isFavorite) => timelineManager.update(ids, (asset) => (asset.isFavorite = isFavorite))}
  onArchive={(ids, visibility) => timelineManager.update(ids, (asset) => (asset.visibility = visibility))}
  onVisibilitySet={handleSetVisibility}
  onAssetDelete={(assetIds) => timelineManager.removeAssets(assetIds)}
  onUndoDelete={(assets) => timelineManager.upsertAssets(assets)}
/>

<section>
  {#if assetMultiSelectManager.selectionActive}
    <div class="fixed inset-s-0 top-0 w-full">
      <AssetSelectControlBar>
        {const Actions = $derived(getAssetBulkActions($t))}
        <CommandPaletteDefaultProvider name={$t('assets')} actions={Object.values(Actions)} />
        <ActionButton action={Actions.CreateSharedLink} />
        <SelectAllAction {timelineManager} assetInteraction={assetMultiSelectManager} />
        <!-- Local Omarchy layer: Add to album by its name, the ink primary, as on Photos -->
        <span class="ws-primary-action ws-select-labelled contents">
          <ActionButton action={Actions.AddToAlbum} type="button" />
        </span>
        <ActionButton action={Actions.Favorite} />
        <ActionButton action={Actions.Unfavorite} />
        <ButtonContextMenu icon={mdiDotsVertical} title={$t('menu')}>
          <DownloadAction menuItem />
          <RotateAction />
          <ActionMenuItem action={Actions.ChangeDate} />
          <ActionMenuItem action={Actions.ChangeDescription} />
          <ActionMenuItem action={Actions.ChangeLocation} />
          <ActionMenuItem action={Actions.Archive} />
          <ActionMenuItem action={Actions.Unarchive} />
          <ActionMenuItem action={Actions.Tag} />
          <DeleteAssetsAction
            menuItem
            onAssetDelete={(assetIds) => timelineManager.removeAssets(assetIds)}
            onUndoDelete={(assets) => timelineManager.upsertAssets(assets)}
          />
          <SetVisibilityAction menuItem onVisibilitySet={handleSetVisibility} />
        </ButtonContextMenu>
      </AssetSelectControlBar>
    </div>
  {/if}
</section>
