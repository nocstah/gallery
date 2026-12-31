import type { TimelineAsset } from '#lib/managers/timeline-manager/types.ts';
import { BaseEventManager } from '#lib/utils/base-event-manager.svelte.ts';
import type {
  AlbumResponseDto,
  AssetBulkUpdateDto,
  AssetResponseDto,
  LoginResponseDto,
  PersonResponseDto,
  ReleaseEventV1,
  SharedLinkResponseDto,
  StackResponseDto,
  UserAdminResponseDto,
} from '@immich/sdk';

export type Events = {
  AppInit: [];
  AppNavigate: [];

  AuthLogin: [LoginResponseDto];
  AuthLogout: [];
  AuthUserLoaded: [UserAdminResponseDto];

  LanguageChange: [{ name: string; code: string; rtl?: boolean }];

  AssetUpdate: [AssetResponseDto];
  AssetsUpdate: [AssetBulkUpdateDto];
  AssetsArchive: [string[]];
  AssetsUnarchive: [TimelineAsset[]];
  AssetsUndoArchive: [TimelineAsset[]];
  AssetsDelete: [string[]];
  AssetsRestore: [string[]];
  AssetEditsApplied: [string];
  AssetsTag: [string[]];
  // Local Omarchy layer: assets an undo changed, fetched fresh; each timeline takes them in, updates or drops them
  AssetsChanged: [TimelineAsset[]];

  // Local Omarchy layer: upstream dropped these when moving albums onto queries. Kioku's sidebar album tree, pinned
  // albums, AlbumShareModal, AlbumBarTitle and folder filing still listen to them (album.query emits them after
  // invalidating upstream's queries).
  AlbumCreate: [AlbumResponseDto];
  AlbumUpdate: [AlbumResponseDto];
  AlbumDelete: [{ id: string }];
  AlbumShare: [AlbumResponseDto];
  AlbumUserDelete: [{ id: string; userId: string }];
  AlbumAddAssets: [{ assetIds: string[]; albumIds: string[] }];
  AlbumRemoveAssets: [{ assetIds: string[]; albumIds: string[] }];

  // Local Omarchy layer: upstream dropped these with v5.11 (its shared-link lists are queries now). Kioku's Share
  // sheets, the shared-link rows, the album tree and the series state still answer a link made, changed or removed
  // (shared-link.service emits them, after refreshing upstream's queries)
  SharedLinkCreate: [SharedLinkResponseDto];
  SharedLinkUpdate: [SharedLinkResponseDto];
  SharedLinkDelete: [SharedLinkResponseDto];

  // #1041: `hiddenFromMyTimeline` tells listeners the receiving space is one the emitting user has
  // hidden from their own timeline, so a timeline showing those assets is now stale. Optional —
  // absent means "not known to be hidden", which listeners must treat as "leave the timeline alone".
  SpaceAddAssets: [{ assetIds: string[]; spaceId: string; hiddenFromMyTimeline?: boolean }];
  SpaceRemoveAssets: [{ assetIds: string[]; spaceId: string }];
  SpaceLinkAlbum: [{ spaceId: string }];
  SpaceUnlinkAlbum: [{ spaceId: string }];
  SpaceUpdate: [{ spaceId: string }];

  PersonUpdate: [PersonResponseDto];
  PersonThumbnailReady: [{ id: string }];
  PersonAssetDelete: [{ id: string; assetId: string }];

  BackupUpload: [{ progress: number; isComplete: boolean }];

  StackCreate: [StackResponseDto];
  /** Unstacked, with assets to handle */
  StackDelete: [{ id: string; assets: AssetResponseDto[] }];
  /** Contains the new stack. If any assets are removed, AssetUpdate events are emitted for each. */
  StackUpdate: [StackResponseDto];

  UserAdminDeleted: [{ id: string }];

  SessionLocked: [];
  SessionDelete: [];

  ReleaseEvent: [ReleaseEventV1];

  WebsocketConnect: [];
};

export const eventManager = new BaseEventManager<Events>();
